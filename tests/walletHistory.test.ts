import assert from "node:assert/strict";
import test from "node:test";

import { AnkrAnalyticsProvider } from "../lib/providers/ankrAnalyticsProvider";
import { BlockscoutAnalyticsProvider } from "../lib/providers/blockscoutAnalyticsProvider";
import { BlockscoutClient } from "../lib/providers/blockscoutClient";

const address = "0x" + "a".repeat(40);
const tx = {
    blockchain: "base",
    hash: "0x" + "1".repeat(64),
    from: address,
    to: "0x" + "b".repeat(40),
    input: "0x1122",
    timestamp: "0x63a85033",
    status: "0x1",
};

test("Blockscout denial falls back to deduplicated, successful Base activity", async () => {
    const blocked = new BlockscoutClient(async () => new Response("", { status: 403 }), true);
    const fallback = new AnkrAnalyticsProvider("", async (_, wallet, token) => {
        assert.equal(wallet, address);
        if (!token) return { result: { transactions: [tx], nextPageToken: "second" } };
        assert.equal(token, "second");
        return { result: { transactions: [
            tx,
            { ...tx, hash: "0x" + "2".repeat(64), timestamp: "1700000000", to: null, nonce: "0x0" },
            { ...tx, hash: "0x" + "3".repeat(64), timestamp: "1800000000", status: "0x0" },
        ] } };
    });
    const result = await new BlockscoutAnalyticsProvider(blocked, fallback).getWalletActivity(address);
    assert.equal(result.method, "ankr");
    assert.equal(result.pagesFetched, 2);
    assert.equal(result.activity.transactionCount, 3);
    assert.equal(result.activity.activeDays, 2);
    assert.equal(result.activity.lastUse, "2023-11-14T22:13:20.000Z");
    assert.equal(result.activity.contractInteractions, 1);
    assert.equal(result.activity.contractsCreated, 1);
});

test("rejects invalid or incomplete responses instead of scoring them as empty", async () => {
    for (const page of [
        { error: { code: -32001 } },
        { result: {} },
        { result: { transactions: [{ ...tx, blockchain: "eth" }] } },
        { result: { transactions: [tx], nextPageToken: "repeated" } },
    ]) {
        const provider = new AnkrAnalyticsProvider("", async () => page);
        await assert.rejects(provider.getWalletActivity(address));
    }
    const empty = new AnkrAnalyticsProvider("", async () => ({ result: { transactions: [] } }));
    assert.equal((await empty.getWalletActivity(address)).activity.transactionCount, 0);
});
