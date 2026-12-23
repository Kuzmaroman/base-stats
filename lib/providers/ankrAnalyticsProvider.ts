import { request } from "node:https";
import { getContractAddress, isAddress, isHash, isHex } from "viem";

import type { BaseWalletActivityResult } from "../../types/baseStats";
import type { BaseAnalyticsProvider } from "./baseAnalyticsProvider";
import { buildWalletActivityFromTxList } from "./blockscoutAnalyticsProvider";
import type { BlockscoutTxListItem } from "./blockscoutClient";

const MAX_PAGES = 10;
const PAGE_SIZE = 1000;
const MAX_PAGE_BYTES = 16 * 1024 * 1024;

export class AnkrApiError extends Error {
    constructor(message: string, readonly status?: number, readonly retryable = false) {
        super(message);
    }
}

export class AnkrAnalyticsProvider implements BaseAnalyticsProvider {
    constructor(
        private readonly key: string,
        private readonly fetchPage = readPage,
    ) {}

    async getWalletActivity(address: string): Promise<BaseWalletActivityResult> {
        const wallet = address.toLowerCase();
        if (!isAddress(wallet)) throw new AnkrApiError("Invalid wallet address.");

        const signal = AbortSignal.timeout(18_000);
        const seenTokens = new Set<string>();
        const history = new Map<string, BlockscoutTxListItem>();
        let pageToken: string | undefined;

        for (let page = 1; page <= MAX_PAGES; page++) {
            const payload = await this.fetchPage(this.key, wallet, pageToken, signal);
            if (payload?.error) {
                const code = Number(payload.error.code);
                throw new AnkrApiError("Ankr rejected history request.", Number.isInteger(code) ? code : undefined);
            }
            const { transactions, nextPageToken } = payload?.result ?? {};
            if (!Array.isArray(transactions) || transactions.length > PAGE_SIZE) {
                throw new AnkrApiError("Invalid Ankr history response.");
            }
            for (const row of transactions) {
                const tx = normalizeTransaction(row, wallet);
                history.set(tx.hash, tx);
            }
            if (nextPageToken == null || nextPageToken === "") {
                return {
                    activity: buildWalletActivityFromTxList(history.size, [...history.values()]),
                    method: "ankr",
                    attempts: 1,
                    pagesFetched: page,
                    transactionsProcessed: history.size,
                };
            }
            if (typeof nextPageToken !== "string" || seenTokens.has(nextPageToken)) {
                throw new AnkrApiError("Invalid Ankr pagination token.");
            }
            seenTokens.add(nextPageToken);
            pageToken = nextPageToken;
        }
        // Never cache a truncated history as a complete score.
        throw new AnkrApiError("Ankr history exceeds the scan limit.");
    }
}

type HistoryPage = {
    error?: { code?: number };
    result?: { transactions?: unknown[]; nextPageToken?: unknown };
};

// Ankr puts the key in the URL. Keep it out of Next fetch logs, redirects and errors.
function readPage(key: string, address: string, pageToken: string | undefined, signal: AbortSignal) {
    return new Promise<HistoryPage>((resolve, reject) => {
        const fail = () => reject(new AnkrApiError("Ankr request failed.", undefined, true));
        const req = request({
            hostname: "rpc.ankr.com",
            path: "/multichain/" + encodeURIComponent(key),
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal,
        }, (response) => {
            const status = response.statusCode ?? 0;
            if (status !== 200) {
                reject(new AnkrApiError("Ankr history unavailable.", status, status >= 500));
                response.destroy();
                return;
            }
            const chunks: Buffer[] = [];
            let size = 0;
            response.on("error", fail);
            response.on("data", (chunk: Buffer) => {
                size += chunk.length;
                if (size > MAX_PAGE_BYTES) {
                    reject(new AnkrApiError("Ankr page too large."));
                    response.destroy();
                    return;
                }
                chunks.push(chunk);
            });
            response.on("end", () => {
                try {
                    resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
                } catch {
                    fail();
                }
            });
        });
        req.on("error", fail);
        req.end(JSON.stringify({
            id: 1,
            jsonrpc: "2.0",
            method: "ankr_getTransactionsByAddress",
            params: {
                address, blockchain: ["base"], includeLogs: false, descOrder: true,
                pageSize: PAGE_SIZE, pageToken,
            },
        }));
    });
}

function normalizeTransaction(row: unknown, wallet: string) {
    const tx = row as Record<string, unknown> | null;
    const from = typeof tx?.from === "string" ? tx.from.toLowerCase() : "";
    const to = typeof tx?.to === "string" ? tx.to.toLowerCase() : tx?.to;
    const creation = to == null || to === "" || to === "0x";
    const seconds = Number(tx?.timestamp);
    const success = tx?.status === "0x1" || tx?.status === "1" || tx?.status === 1;
    const failed = tx?.status === "0x0" || tx?.status === "0" || tx?.status === 0;

    if (tx?.blockchain !== "base" || typeof tx.hash !== "string" || !isHash(tx.hash)
        || !isAddress(from) || (!creation && (typeof to !== "string" || !isAddress(to)))
        || (from !== wallet && to !== wallet) || (!success && !failed)
        || !Number.isSafeInteger(seconds) || seconds <= 0 || seconds > 9999999999
        || !isHex(tx.input, { strict: true })) {
        throw new AnkrApiError("Invalid Base transaction in Ankr history.");
    }

    let contractAddress: string | undefined;
    if (creation && success) {
        if (typeof tx.nonce !== "string" || !/^(0x[0-9a-f]+|[0-9]+)$/i.test(tx.nonce)) {
            throw new AnkrApiError("Missing deployment nonce.");
        }
        contractAddress = getContractAddress({ from, nonce: BigInt(tx.nonce) });
    }

    return {
        hash: tx.hash.toLowerCase(),
        timeStamp: String(seconds),
        to: creation ? null : to,
        input: tx.input,
        isError: failed ? "1" : "0",
        contractAddress,
    };
}
