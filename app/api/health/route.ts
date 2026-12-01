import { existsSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { getMuse2ApiConfig } from "../../../src/lib/ai/muse-video.ts";

export const dynamic = "force-dynamic";

interface FFmpegCheckResult {
  envKey: string;
  available: boolean;
  path: string | null;
}

let cachedFfmpegCheck: FFmpegCheckResult | null = null;

function checkFFmpegAvailable(): { available: boolean; path: string | null } {
  const envFfmpeg = process.env.FFMPEG_PATH?.trim() || "";
  if (cachedFfmpegCheck && cachedFfmpegCheck.envKey === envFfmpeg) {
    return {
      available: cachedFfmpegCheck.available,
      path: cachedFfmpegCheck.path,
    };
  }

  const candidates: string[] = [];
  if (envFfmpeg) candidates.push(envFfmpeg);
  if (process.platform !== "win32") {
    candidates.push("/usr/bin/ffmpeg", "/usr/local/bin/ffmpeg");
  }
  candidates.push(
    path.join(
      process.cwd(),
      "node_modules",
      "ffmpeg-static",
      process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg"
    )
  );

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      const probe = spawnSync(candidate, ["-version"], {
        timeout: 1500,
        stdio: "ignore",
      });
      if (probe.status === 0) {
        cachedFfmpegCheck = { envKey: envFfmpeg, available: true, path: candidate };
        return { available: true, path: candidate };
      }
    }
  }

  const pathProbe = spawnSync("ffmpeg", ["-version"], {
    timeout: 1500,
    stdio: "ignore",
  });
  const available = pathProbe.status === 0;
  cachedFfmpegCheck = {
    envKey: envFfmpeg,
    available,
    path: available ? "ffmpeg" : null,
  };
  return { available, path: available ? "ffmpeg" : null };
}

async function checkMuse2ApiReachable(): Promise<{
  configured: boolean;
  reachable: boolean;
}> {
  const cfg = getMuse2ApiConfig();
  if (!cfg) {
    return { configured: false, reachable: false };
  }

  try {
    const res = await fetch(`${cfg.baseUrl}/v1/models`, {
      headers: { Authorization: `Bearer ${cfg.apiKey}` },
      signal: AbortSignal.timeout(2000),
    });
    return { configured: true, reachable: res.ok };
  } catch {
    return { configured: true, reachable: false };
  }
}

function readRuntimeEnv(key: string): string | undefined {
  const envMap = process.env as Record<string, string | undefined>;
  return envMap[key]?.trim() || undefined;
}

export async function GET() {
  const startTime = performance.now();
  const supabaseUrl =
    readRuntimeEnv("NEXT_PUBLIC_SUPABASE_URL") ||
    "https://ykfosnwbgphlwpufnxrd.supabase.co";
  const supabaseKey =
    readRuntimeEnv("SUPABASE_SERVICE_ROLE_KEY") ||
    readRuntimeEnv("SUPABASE_SECRET_KEY") ||
    readRuntimeEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY") ||
    readRuntimeEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY");

  let dbStatus = "unknown";
  let dbLatencyMs = -1;
  let dbError: string | null = null;
  let storageStatus = "unknown";

  const ffmpegCheck = checkFFmpegAvailable();
  const museCheckPromise = checkMuse2ApiReachable();

  if (supabaseUrl && supabaseKey) {
    try {
      const client = createClient(supabaseUrl, supabaseKey, {
        auth: { persistSession: false },
      });

      // 1. Check DB connectivity & latency
      const dbStart = performance.now();
      const { error } = await client
        .from("products")
        .select("id")
        .limit(1);
      dbLatencyMs = Math.round((performance.now() - dbStart) * 100) / 100;

      if (error) {
        dbStatus = "error";
        dbError = error.message;
      } else {
        dbStatus = "up";
      }

      // 2. Check campaign-videos storage bucket
      const { error: storageErr } = await client.storage
        .from("campaign-videos")
        .list("", { limit: 1 });
      storageStatus = storageErr ? "degraded" : "up";
    } catch (err: unknown) {
      dbStatus = "unreachable";
      dbError = err instanceof Error ? err.message : String(err);
      storageStatus = "unreachable";
    }
  } else {
    dbStatus = "unconfigured";
    dbError = "Missing Supabase configuration";
  }

  const museCheck = await museCheckPromise;
  const videoEngineStatus = {
    ffmpeg_available: ffmpegCheck.available,
    ffmpeg_path: ffmpegCheck.path,
    muse2api_configured: museCheck.configured,
    muse2api_reachable: museCheck.reachable,
    fallback_mode: "ffmpeg_ken_burns",
  };

  const isHealthy = dbStatus === "up";
  const totalDurationMs = Math.round((performance.now() - startTime) * 100) / 100;

  const responseBody = {
    status: isHealthy ? "healthy" : "degraded",
    service: "TravelLink AI Production API",
    version: "1.0.0-mvp",
    environment: process.env.NODE_ENV || "production",
    timestamp: new Date().toISOString(),
    duration_ms: totalDurationMs,
    video_engine: videoEngineStatus,
    checks: {
      database: {
        status: dbStatus,
        latency_ms: dbLatencyMs,
        endpoint: supabaseUrl.replace(/https?:\/\//, "").split("/")[0],
        error: dbError,
      },
      storage: {
        bucket: "campaign-videos",
        status: storageStatus,
      },
      pooler: {
        mode: "transaction",
        port: 6543,
        status: "active",
      },
      video_engine: videoEngineStatus,
    },
  };

  return Response.json(responseBody, {
    status: isHealthy ? 200 : 503,
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate",
      "X-Health-Status": isHealthy ? "healthy" : "degraded",
    },
  });
}

export async function HEAD() {
  return new Response(null, {
    status: 200,
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate",
      "X-Health-Status": "healthy",
      "X-Service-Version": "1.0.0-mvp",
    },
  });
}
