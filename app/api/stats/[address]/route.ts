import { NextResponse } from "next/server";

import { BlockscoutAnalyticsProvider } from "../../../../lib/providers/blockscoutAnalyticsProvider";
import { BlockscoutApiError, BlockscoutClient } from "../../../../lib/providers/blockscoutClient";
import { AnkrAnalyticsProvider, AnkrApiError } from "../../../../lib/providers/ankrAnalyticsProvider";
import { createBaseStatsService } from "../../../../lib/services/baseStatsService";
import type { BaseStats, ErrorResponse } from "../../../../types/baseStats";

type RouteContext = {
    params: Promise<{ address: string }> | { address: string };
};

export async function GET(
    _request: Request,
    context: RouteContext,
): Promise<NextResponse<BaseStats | ErrorResponse>> {
    const startedAt = Date.now();
    const { address } = await Promise.resolve(context.params);

    if (!isValidWalletAddress(address)) {
        return NextResponse.json(
            {
                error: {
                    code: "INVALID_ADDRESS",
                    message:
                        "Address must be a valid 20-byte EVM address on Base.",
                },
            },
            { status: 400 },
        );
    }

    try {
        const key = process.env.ANKR_API_KEY?.trim();
        const fallback = key ? new AnkrAnalyticsProvider(key) : undefined;
        const baseStatsService = createBaseStatsService(new BlockscoutAnalyticsProvider(
            new BlockscoutClient(fetch, Boolean(fallback)),
            fallback,
        ));
        const result = await baseStatsService.getStatsResult(address);

        console.log("[Base Stats][Route] /api/stats completed", {
            address: result.stats.address,
            durationMs: Date.now() - startedAt,
            cacheSource: result.cacheSource,
            method: result.method,
            attempts: result.attempts,
            pagesFetched: result.pagesFetched,
            transactionsProcessed: result.transactionsProcessed,
            fallbackReason: result.fallbackReason,
        });

        return NextResponse.json(result.stats, {
            headers: result.cacheSource === "stale"
                ? { "X-Base-Stats-Stale-Since": result.cachedAt }
                : undefined,
        });
    } catch (error) {
        console.error("[Base Stats][Route] /api/stats failed", {
            durationMs: Date.now() - startedAt,
            providerStatus: error instanceof BlockscoutApiError || error instanceof AnkrApiError
                ? error.status : undefined,
            queryName: error instanceof BlockscoutApiError ? error.queryName : undefined,
            reason: error instanceof Error ? error.message : "Unknown error",
        });

        if (error instanceof BlockscoutApiError || error instanceof AnkrApiError) {
            if (error instanceof AnkrApiError ? !error.retryable : error.accessDenied) {
                return NextResponse.json(
                    {
                        error: {
                            code: "STATS_PROVIDER_UNAVAILABLE",
                            message: "Base wallet history is temporarily unavailable. Please try again later.",
                        },
                    },
                    { status: 503 },
                );
            }

            return NextResponse.json(
                {
                    error: {
                        code: "STATS_PROVIDER_ERROR",
                        message: "Failed to load Base wallet stats. Please try again.",
                    },
                },
                { status: 502 },
            );
        }

        return NextResponse.json(
            {
                error: {
                    code: "STATS_PROVIDER_ERROR",
                    message: "Failed to load Base wallet stats. Please try again.",
                },
            },
            { status: 500 },
        );
    }
}

function isValidWalletAddress(address: string): boolean {
    return /^0x[a-fA-F0-9]{40}$/.test(address);
}
