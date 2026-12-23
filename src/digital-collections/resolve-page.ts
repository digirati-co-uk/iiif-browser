import { digitalCollections } from "./index";

// Only unrecognised links should fall through to the ordinary IIIF fetch.
// Keep this stricter behaviour separate from the public nullable probe API.
export async function resolveCollectionPage(url: string, request: RequestInit) {
  for (const collection of digitalCollections) {
    if (!(await collection.supported(url))) continue;

    const hint = "Try again or paste the direct IIIF manifest URL.";
    const controller = new AbortController();
    const cancel = () => controller.abort();
    request.signal?.throwIfAborted();
    request.signal?.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const cancelled = new Promise<never>((_, reject) => {
        controller.signal.addEventListener(
          "abort",
          () => reject(controller.signal.reason),
          { once: true },
        );
      });
      const result = await Promise.race([
        collection.toIIIF(url, {
          requestInitOptions: { ...request, signal: controller.signal },
        }),
        cancelled,
      ]);
      if (result) return result;
    } catch {
      request.signal?.throwIfAborted();
      if (controller.signal.aborted) {
        throw new Error(
          `Reading the link from ${collection.name} timed out. ${hint}`,
        );
      }
      throw new Error(
        `Could not open the link from ${collection.name}. ${hint}`,
      );
    } finally {
      clearTimeout(timer);
      request.signal?.removeEventListener("abort", cancel);
    }
    throw new Error(
      `No IIIF resource was available from ${collection.name}. ${hint}`,
    );
  }

  return null;
}
