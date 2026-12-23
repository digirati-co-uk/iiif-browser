import { describe, expect, it, vi } from "vitest";
import { createEmitter } from "../src/events";
import {
  type BrowserStoreConfig,
  createBrowserStore,
  type HistoryItem,
} from "../src/stores/browser-store";

const leedsUrl =
  "https://explore.library.leeds.ac.uk/special-collections-explore/372659/horae_beatae_mariae_virginis";
const manifestUrl = "https://iiif.library.leeds.ac.uk/presentation/cc/pfk4sgw8";

const baseConfig: Omit<
  BrowserStoreConfig,
  "initialHistory" | "initialHistoryCursor"
> = {
  historyLimit: 100,
  restoreFromLocalStorage: false,
  saveToLocalStorage: false,
  localStorageKey: "@test/browser-digital-collections",
  collectionUrlMapping: {},
  collectionUrlMappingParams: {},
  seedCollections: [],
};

function createHistoryItem(route: string, url: string): HistoryItem {
  return {
    route,
    url,
    resource: null,
    timestamp: new Date().toISOString(),
  };
}

describe("browser digital collections", () => {
  it("loads a supported Leeds page as its IIIF manifest", async () => {
    const store = createTestStore();

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = String(input);

        if (url === leedsUrl) {
          return new Response(
            `<p><strong>Manifest:</strong> ${manifestUrl}</p>`,
            {
              status: 200,
              headers: { "Content-Type": "text/html" },
            },
          );
        }

        if (url === manifestUrl) {
          return new Response(
            JSON.stringify({
              "@context": "http://iiif.io/api/presentation/3/context.json",
              id: manifestUrl,
              type: "Manifest",
              label: { en: ["Horae Beatae Mariae Virginis"] },
              items: [],
            }),
            {
              status: 200,
              headers: { "Content-Type": "application/json" },
            },
          );
        }

        return new Response("not found", { status: 404 });
      });

    try {
      await store.getState().loadResource(leedsUrl);

      const location = store.getState().history.location;
      expect(location.pathname).toBe("/manifest");

      const params = new URLSearchParams(location.search);
      expect(params.get("id")).toBe(manifestUrl);
      expect(
        store.getState().getLoadedResource(manifestUrl)?.resource,
      ).toMatchObject({
        id: manifestUrl,
        type: "Manifest",
      });
      expect(store.getState().historyList[0]).toMatchObject({
        url: leedsUrl,
        resource: manifestUrl,
        route: `/manifest?id=${encodeURIComponent(manifestUrl)}`,
      });
      expect(fetchSpy).toHaveBeenCalledWith(
        leedsUrl,
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
      expect(fetchSpy).toHaveBeenCalledWith(
        manifestUrl,
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );

      await store.getState().loadResource(leedsUrl);

      const leedsFetches = fetchSpy.mock.calls.filter(
        ([input]) => String(input) === leedsUrl,
      );
      const manifestFetches = fetchSpy.mock.calls.filter(
        ([input]) => String(input) === manifestUrl,
      );

      expect(leedsFetches).toHaveLength(1);
      expect(manifestFetches).toHaveLength(2);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

function createTestStore() {
  return createBrowserStore({
    emitter: createEmitter({}),
    ...baseConfig,
    initialHistory: [createHistoryItem("/", "iiif://home")],
    initialHistoryCursor: 0,
  });
}

describe("pasted collection page failures", () => {
  it.each([403, 200])(
    "does not retry an unresolved HTML page as JSON (HTTP %i)",
    async (status) => {
      const store = createTestStore();
      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValue(
          new Response("<html>No manifest</html>", { status }),
        );
      try {
        await store.getState().loadResource(leedsUrl);
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        expect(store.getState().omnibarValue).toBe(leedsUrl);
        expect(store.getState().loaded[leedsUrl]?.error).toContain(
          "direct IIIF manifest URL",
        );
        expect(
          new URLSearchParams(store.getState().history.location.search).get(
            "id",
          ),
        ).toBe(leedsUrl);
        await store.getState().resolve(leedsUrl);
        expect(store.getState().history.location.pathname).toBe("/loading");
      } finally {
        fetchSpy.mockRestore();
      }
    },
  );

  it("aborts a stalled lookup and permits retrying the same link", async () => {
    vi.useFakeTimers();
    const store = createTestStore();
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementationOnce(() => new Promise<Response>(() => {}))
      .mockResolvedValueOnce(new Response(`<p>Manifest: ${manifestUrl}</p>`))
      .mockResolvedValueOnce(
        Response.json({ id: manifestUrl, type: "Manifest", items: [] }),
      );
    try {
      const pending = store.getState().loadResource(leedsUrl);
      await vi.advanceTimersByTimeAsync(10_000);
      await pending;
      expect(fetchSpy.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
      expect(store.getState().loaded[leedsUrl]?.error).toContain("timed out");
      await store.getState().loadResource(leedsUrl);
      expect(store.getState().history.location.pathname).toBe("/manifest");
      expect(store.getState().loaded[leedsUrl]?.error).toBeUndefined();
      expect(fetchSpy).toHaveBeenCalledTimes(3);
    } finally {
      fetchSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it("cancels a stale lookup silently when navigating to a direct manifest", async () => {
    const store = createTestStore();
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementationOnce(() => new Promise<Response>(() => {}))
      .mockResolvedValueOnce(
        Response.json({ id: manifestUrl, type: "Manifest", items: [] }),
      );
    try {
      const pending = store.getState().loadResource(leedsUrl);
      await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
      await store.getState().loadResource(manifestUrl);
      await pending;
      expect(fetchSpy.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
      expect(store.getState().loaded[leedsUrl]).toBeUndefined();
      expect(store.getState().history.location.pathname).toBe("/manifest");
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
