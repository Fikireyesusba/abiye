"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Camera, FileUp, RotateCcw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { submitIdentityCheck } from "@/lib/identity/actions";

export type IdentityFormText = {
  step1: string; selfieHelp: string; openCamera: string; takePhoto: string; retake: string; cameraDenied: string; cameraMissing: string;
  step2: string; docType: string; fayda: string; passport: string; docNumber: string; docExpiry: string; front: string; back: string;
  fileHelp: string; send: string; sending: string; needSelfie: string; needFront: string; needNumber: string; fileTooLarge: string;
  privacy: string; errors: Record<string, string>;
};

const FIELD = "mt-1 block h-10 w-full rounded-md border bg-background px-3 text-sm";
const MAX_SIDE = 1600;
const MAX_PDF = 2 * 1024 * 1024;

/** A phone photo of a document, made smaller in the browser (the upload limit is a few MB). PDFs are sent as they are. */
async function shrink(file: File): Promise<Blob | null> {
  if (file.type === "application/pdf") return file.size <= MAX_PDF ? file : null;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((res) => c.toBlob((b) => res(b), "image/jpeg", 0.85));
  } catch {
    return file.size <= MAX_PDF ? file : null;
  }
}

/**
 * Live selfie (front camera only — no gallery) and the ID document. Sent once; the person cannot open the files again.
 */
export function IdentityForm({ text }: { text: IdentityFormText }) {
  const router = useRouter();
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [camera, setCamera] = useState<"off" | "on">("off");
  const [selfie, setSelfie] = useState<Blob | null>(null);
  const [selfieUrl, setSelfieUrl] = useState<string | null>(null);
  const [docType, setDocType] = useState<"fayda" | "passport">("fayda");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const stop = () => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setCamera("off");
  };
  useEffect(() => () => stream.current?.getTracks().forEach((t) => t.stop()), []);
  // The <video> exists only once the camera is "on": attach the stream after that render.
  useEffect(() => {
    const v = video.current;
    if (camera !== "on" || !v || !stream.current) return;
    v.srcObject = stream.current;
    void v.play().catch(() => {});
  }, [camera]);
  useEffect(() => () => { if (selfieUrl) URL.revokeObjectURL(selfieUrl); }, [selfieUrl]);

  const open = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) return setError(text.cameraMissing);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: false });
      stream.current = s;
      setCamera("on");
    } catch (e) {
      const name = (e as { name?: string })?.name;
      setError(name === "NotAllowedError" || name === "SecurityError" ? text.cameraDenied : text.cameraMissing);
    }
  };

  const take = () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const k = Math.min(1, 1080 / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(v.videoWidth * k);
    c.height = Math.round(v.videoHeight * k);
    c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
    c.toBlob((b) => {
      if (!b) return;
      setSelfie(b);
      setSelfieUrl(URL.createObjectURL(b));
      stop();
    }, "image/jpeg", 0.9);
  };

  const submit = (form: HTMLFormElement) => {
    setError(null);
    const fd = new FormData(form);
    if (!selfie) return setError(text.needSelfie);
    if (!String(fd.get("docNumber") ?? "").trim()) return setError(text.needNumber);
    const front = fd.get("front");
    const back = fd.get("back");
    if (!(front instanceof File) || front.size === 0) return setError(text.needFront);
    start(async () => {
      const out = new FormData();
      out.set("docType", String(fd.get("docType")));
      out.set("docNumber", String(fd.get("docNumber")));
      out.set("docExpiry", String(fd.get("docExpiry") ?? ""));
      out.set("selfie", new File([selfie], "selfie.jpg", { type: "image/jpeg" }));
      const f = await shrink(front);
      if (!f) return setError(text.fileTooLarge);
      out.set("front", new File([f], f.type === "application/pdf" ? "front.pdf" : "front.jpg", { type: f.type }));
      if (back instanceof File && back.size > 0) {
        const b = await shrink(back);
        if (!b) return setError(text.fileTooLarge);
        out.set("back", new File([b], b.type === "application/pdf" ? "back.pdf" : "back.jpg", { type: b.type }));
      }
      const res = await submitIdentityCheck(out).catch(() => ({ ok: false as const, error: "unexpected" as const }));
      if (!res.ok) return setError(text.errors[res.error] ?? text.errors.unexpected);
      router.refresh();
    });
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(e.currentTarget); }} className="space-y-6" data-testid="identity-form">
      <section className="space-y-3">
        <h2 className="font-semibold">{text.step1}</h2>
        <p className="text-sm text-muted-foreground">{text.selfieHelp}</p>
        <div className="overflow-hidden rounded-xl border bg-muted/40">
          {camera === "on" ? (
            // Shown mirrored like a mirror; the photo itself is saved the right way round.
            <video ref={video} playsInline muted className="aspect-square w-full -scale-x-100 object-cover" data-testid="identity-video" />
          ) : selfieUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={selfieUrl} alt="" className="aspect-square w-full object-cover" data-testid="identity-selfie-preview" />
          ) : (
            <div className="flex aspect-square w-full items-center justify-center text-muted-foreground"><Camera className="size-12" aria-hidden /></div>
          )}
        </div>
        <div className="flex gap-2">
          {camera === "on" ? (
            <Button type="button" onClick={take} className="flex-1" data-testid="identity-take"><Camera /> {text.takePhoto}</Button>
          ) : (
            <Button type="button" variant={selfie ? "outline" : "default"} onClick={open} className="flex-1" data-testid="identity-camera">
              {selfie ? <><RotateCcw /> {text.retake}</> : <><Camera /> {text.openCamera}</>}
            </Button>
          )}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">{text.step2}</h2>
        <label className="block text-sm">{text.docType}
          <select name="docType" value={docType} onChange={(e) => setDocType(e.target.value as "fayda" | "passport")} className={FIELD} data-testid="identity-doc-type">
            <option value="fayda">{text.fayda}</option>
            <option value="passport">{text.passport}</option>
          </select>
        </label>
        <label className="block text-sm">{text.docNumber}
          <input name="docNumber" required maxLength={30} autoComplete="off" className={FIELD} data-testid="identity-doc-number" />
        </label>
        <label className="block text-sm">{text.docExpiry}
          <input name="docExpiry" type="date" className={FIELD} data-testid="identity-doc-expiry" />
        </label>
        <p className="text-xs text-muted-foreground">{text.fileHelp}</p>
        <label className="block text-sm">{text.front}
          <input name="front" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" capture="environment" required className="mt-1 block w-full text-sm" data-testid="identity-front" />
        </label>
        {docType === "fayda" && (
          <label className="block text-sm">{text.back}
            <input name="back" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" capture="environment" className="mt-1 block w-full text-sm" data-testid="identity-back" />
          </label>
        )}
      </section>

      <p className="flex items-start gap-2 rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground"><ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> {text.privacy}</p>
      {error && <p role="alert" className="text-sm text-destructive" data-testid="identity-error">{error}</p>}
      <Button type="submit" className="w-full" disabled={pending} data-testid="identity-send"><FileUp /> {pending ? text.sending : text.send}</Button>
    </form>
  );
}
