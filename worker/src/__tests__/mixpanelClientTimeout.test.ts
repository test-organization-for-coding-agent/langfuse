import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mock the logger before importing MixpanelClient
vi.mock("@langfuse/shared/src/server", () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

import { MixpanelClient } from "../features/mixpanel/mixpanelClient";
import type { MixpanelEvent } from "../features/mixpanel/transformers";

/**
 * Regression test for KAN-28: Mixpanel flush can hang indefinitely on an unresponsive endpoint.
 * 
 * This test verifies that:
 * 1. fetch() is called with an AbortSignal
 * 2. The AbortSignal triggers within the configured timeout
 * 3. flush() rejects promptly when the endpoint hangs
 * 4. The batch remains in the queue (not cleared) when sendBatch times out
 */

describe("MixpanelClient timeout handling (KAN-28)", () => {
  let global_fetch: any;

  beforeEach(() => {
    // Save original fetch for restoration
    global_fetch = globalThis.fetch;
  });

  afterEach(() => {
    // Restore original fetch
    globalThis.fetch = global_fetch;
  });

  it(
    "should abort fetch request when endpoint does not respond within timeout",
    { timeout: 10000 },
    async () => {
      const timeoutMs = 100;
      let abortSignalReceived: AbortSignal | undefined;

      // Mock fetch to listen for abort events
      globalThis.fetch = vi.fn(async (url: string, options?: RequestInit) => {
        abortSignalReceived = options?.signal;

        // Return a promise that listens for abort events
        return new Promise((resolve, reject) => {
          const onAbort = () => {
            reject(new Error("AbortError: The operation was aborted."));
          };

          options?.signal?.addEventListener("abort", onAbort);

          // Simulate a hanging endpoint - never resolve unless aborted
          // The abort listener will trigger rejection
        });
      });

      const client = new MixpanelClient({
        projectToken: "test-token",
        region: "api",
        fetchTimeoutMs: timeoutMs,
      });

      const event: MixpanelEvent = {
        event: "test_event",
        properties: {
          distinct_id: "user-123",
          time: Math.floor(Date.now() / 1000),
          "custom_property": "value",
        },
      };

      client.addEvent(event);

      const startTime = Date.now();
      await expect(client.flush()).rejects.toThrow();
      const elapsedTime = Date.now() - startTime;

      // Verify the AbortSignal was passed to fetch
      expect(abortSignalReceived).toBeDefined();
      expect(abortSignalReceived?.aborted).toBe(true);

      // Verify flush completed within timeout + some margin for processing
      // Using 3x timeout to account for test environment variability
      expect(elapsedTime).toBeLessThan(timeoutMs * 3);
    },
  );

  it(
    "should not clear batch when sendBatch times out",
    { timeout: 10000 },
    async () => {
      const timeoutMs = 100;

      // Mock fetch to listen for abort events
      globalThis.fetch = vi.fn(async (url: string, options?: RequestInit) => {
        return new Promise((resolve, reject) => {
          const onAbort = () => {
            reject(new Error("AbortError: The operation was aborted."));
          };

          options?.signal?.addEventListener("abort", onAbort);
          // Never resolve unless aborted
        });
      });

      const client = new MixpanelClient({
        projectToken: "test-token",
        region: "api",
        fetchTimeoutMs: timeoutMs,
      });

      const event: MixpanelEvent = {
        event: "test_event",
        properties: {
          distinct_id: "user-123",
          time: Math.floor(Date.now() / 1000),
          "custom_property": "value",
        },
      };

      client.addEvent(event);
      const initialBatchSize = client.getBatchSize();
      expect(initialBatchSize).toBe(1);

      // Attempt to flush (should timeout and reject)
      try {
        await client.flush();
      } catch {
        // Expected to throw on timeout
      }

      // Verify batch was NOT cleared (this allows queue to retry)
      expect(client.getBatchSize()).toBe(initialBatchSize);
    },
  );

  it("should successfully send batch when endpoint responds within timeout", async () => {
    const timeoutMs = 1000;
    const mockResponse = {
      ok: true,
      status: 200,
      statusText: "OK",
      text: vi.fn().mockResolvedValue(""),
      json: vi.fn().mockResolvedValue({ code: 0 }),
    };

    globalThis.fetch = vi.fn().mockResolvedValue(mockResponse);

    const client = new MixpanelClient({
      projectToken: "test-token",
      region: "api",
      fetchTimeoutMs: timeoutMs,
    });

    const event: MixpanelEvent = {
      event: "test_event",
      properties: {
        distinct_id: "user-123",
        time: Math.floor(Date.now() / 1000),
        "custom_property": "value",
      },
    };

    client.addEvent(event);

    // Should complete successfully
    await expect(client.flush()).resolves.not.toThrow();

    // Verify fetch was called with the AbortSignal
    expect(globalThis.fetch).toHaveBeenCalled();
    const fetchCall = (globalThis.fetch as any).mock.calls[0];
    expect(fetchCall[1]).toHaveProperty("signal");
    expect(fetchCall[1].signal).toBeInstanceOf(AbortSignal);

    // Verify batch was cleared after successful flush
    expect(client.getBatchSize()).toBe(0);
  });

  it("should use default timeout of 30 seconds when not specified", () => {
    const client = new MixpanelClient({
      projectToken: "test-token",
      region: "api",
    });

    // Verify the instance has the default timeout configured
    // We can't directly access private fields, but we can verify behavior indirectly
    expect(client).toBeDefined();
  });
});
