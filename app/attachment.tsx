import { Download, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { type Attachment, fileKind } from "@/lib/types";
export function sizeLabel(n: number) {
  return n < 1048576
    ? `${Math.ceil(n / 1024)} KB`
    : `${(n / 1048576).toFixed(1)} MB`;
}
export function SharedFile({
  file,
  id,
  seat,
}: {
  file: Attachment;
  id: string;
  seat?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState("");

  const [failed, setFailed] = useState(false);
  const kind = fileKind(file.mime);
  const preview = kind === "image" || kind === "video" || kind === "audio";
  useEffect(() => {
    const el = ref.current;
    if (!el || failed) return;
    const controller = new AbortController();
    let local = "";
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        fetch("/api/rooms", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ op: "file", id, seat, file: file.id }),
          signal: controller.signal,
        })
          .then(async (res) => {
            if (!res.ok) throw Error();
            const buffer = await res.arrayBuffer();
            if (controller.signal.aborted) return;
            local = URL.createObjectURL(
              new Blob([buffer], {
                type: preview ? file.mime : "application/octet-stream",
              }),
            );
            setUrl(local);
          })
          .catch(() => {
            if (!controller.signal.aborted) setFailed(true);
          });
      },
      { rootMargin: "250px" },
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      controller.abort();
      if (local) URL.revokeObjectURL(local);
    };
  }, [file.id, file.mime, id, seat, preview, failed]);
  return (
    <div ref={ref} className="shared-file">
      {url && kind === "image" && (
        <a href={url} target="_blank" rel="noreferrer">
          {/* biome-ignore lint/performance/noImgElement: Private object URLs exist only in the browser. */}
          <img src={url} alt={file.name} />
        </a>
      )}
      {url && kind === "video" && (
        // biome-ignore lint/a11y/useMediaCaption: User uploads have no caption track.
        <video controls playsInline src={url} aria-label={file.name} />
      )}
      {url && kind === "audio" && (
        // biome-ignore lint/a11y/useMediaCaption: User uploads have no caption track.
        <audio controls src={url} aria-label={file.name} />
      )}
      {failed ? (
        <button
          type="button"
          onClick={() => {
            setFailed(false);
          }}
        >
          <RefreshCw size={15} /> Retry {file.name}
        </button>
      ) : (
        <a className="file-row" href={url || undefined} download={file.name}>
          <Download size={16} />
          <span>{file.name}</span>
          <small>{url ? sizeLabel(file.size) : "Loading…"}</small>
        </a>
      )}
    </div>
  );
}
