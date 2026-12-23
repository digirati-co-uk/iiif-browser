import { useBrowserI18n } from "../i18n";
import { useStore } from "zustand";
import {
  useBrowserStoreContext,
  useLastUrl,
  useSearchParams,
} from "../context";

export function NotFoundPage() {
  const { t } = useBrowserI18n();
  const store = useBrowserStoreContext();
  const lastUrl = useLastUrl();
  const [searchParams] = useSearchParams();
  const error = searchParams.get("error");
  const id = searchParams.get("id");
  const resource = useStore(store, (s) => {
    return s.loaded[id || lastUrl];
  });

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center h-full">
        <h1 className="text-4xl font-bold">{t("error", "Error")}</h1>
        <p className="text-lg">{error}</p>
      </div>
    );
  }

  if (resource?.error) {
    return (
      <div className="flex flex-col items-center justify-center h-full">
        <h1 className="text-4xl font-bold">{t("error", "Error")}</h1>
        <p className="text-lg">{resource.error}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center h-full">
      <h1 className="text-4xl font-bold">404</h1>
      <p className="text-lg">{t("pageNotFound", "Page not found")}</p>
      {id && (
        <a
          href={`/collections/${id}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-blue-500 underline text-sm"
        >
          {id}
        </a>
      )}
    </div>
  );
}
