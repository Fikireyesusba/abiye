"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Camera, CheckCircle2, FileUp, ImageUp, RotateCcw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { submitIdentityDocument, submitIdentitySelfie } from "@/lib/identity/actions";
import { DateInput } from "@/components/ui/date-input";

export type IdentityFormText = {
  step1: string; selfieHelp: string; faceHint: string; tooDark: string; tooBright: string; blurry: string; openCamera: string; takePhoto: string; retake: string; cameraDenied: string; cameraMissing: string;
  step2: string; docType: string; fayda: string; passport: string; docNumber: string; docExpiry: string; front: string; back: string; uploadFront: string; uploadBack: string; changeFile: string;
  fileHelp: string; sendSelfie: string; sendDocument: string; sending: string; needSelfie: string; needFront: string; needNumber: string; needExpiry: string; fileTooLarge: string;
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
 * A quick check of the face area (inside the green circle) before the selfie is accepted: not too dark, not washed out,
 * not blurred (variance of a Laplacian filter on a small grey copy). Reviewers still decide; this only avoids useless photos.
 */
function quality(src: HTMLCanvasElement): "tooDark" | "tooBright" | "blurry" | null {
  const n = 160;
  const c = document.createElement("canvas");
  c.width = n;
  c.height = n;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  // Middle 60% of the square: where the circle is.
  const m = src.width * 0.2;
  ctx.drawImage(src, m, m, src.width - 2 * m, src.height - 2 * m, 0, 0, n, n);
  const d = ctx.getImageData(0, 0, n, n).data;
  const g = new Float32Array(n * n);
  let sum = 0;
  for (let i = 0; i < n * n; i++) {
    g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    sum += g[i];
  }
  const mean = sum / (n * n);
  if (mean < 45) return "tooDark";
  if (mean > 225) return "tooBright";
  let s1 = 0, s2 = 0, k = 0;
  for (let y = 1; y < n - 1; y++) {
    for (let x = 1; x < n - 1; x++) {
      const i = y * n + x;
      const l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - n] - g[i + n];
      s1 += l;
      s2 += l * l;
      k++;
    }
  }
  const variance = s2 / k - (s1 / k) ** 2;
  return variance < 12 ? "blurry" : null;
}

/** Step 1: the live selfie (front camera only — no gallery), sent and reviewed on its own. The person cannot open it again. */
export function SelfieForm({ text }: { text: IdentityFormText }) {
  const router = useRouter();
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [camera, setCamera] = useState<"off" | "on">("off");
  const [selfie, setSelfie] = useState<Blob | null>(null);
  const [selfieUrl, setSelfieUrl] = useState<string | null>(null);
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
    setError(null);
    // The square the person sees (centre of the frame, like object-cover), so the face in the green circle is the photo.
    const side = Math.min(v.videoWidth, v.videoHeight);
    const sx = (v.videoWidth - side) / 2;
    const sy = (v.videoHeight - side) / 2;
    const out = Math.min(1080, side);
    const c = document.createElement("canvas");
    c.width = out;
    c.height = out;
    c.getContext("2d")!.drawImage(v, sx, sy, side, side, 0, 0, out, out);
    const problem = quality(c);
    if (problem) return setError(text[problem]);
    c.toBlob((b) => {
      if (!b) return;
      setSelfie(b);
      setSelfieUrl(URL.createObjectURL(b));
      stop();
    }, "image/jpeg", 0.9);
  };

  const send = () => {
    setError(null);
    if (!selfie) return setError(text.needSelfie);
    start(async () => {
      const out = new FormData();
      out.set("selfie", new File([selfie], "selfie.jpg", { type: "image/jpeg" }));
      const res = await submitIdentitySelfie(out).catch(() => ({ ok: false as const, error: "unexpected" as const }));
      if (!res.ok) return setError(text.errors[res.error] ?? text.errors.unexpected);
      router.refresh();
    });
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); send(); }} className="space-y-4" data-testid="identity-selfie-form">
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">{text.selfieHelp}</p>
        <div className="overflow-hidden rounded-xl border bg-muted/40">
          {camera === "on" ? (
            // Shown mirrored like a mirror; the photo itself is saved the right way round.
            <div className="relative">
              <video ref={video} playsInline muted className="aspect-square w-full -scale-x-100 object-cover" data-testid="identity-video" />
              {/* Green face guide: the whole face inside the circle; the rest is dimmed. */}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden>
                <div className="aspect-square w-[64%] -translate-y-[7%] rounded-full border-4 border-green-500 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" data-testid="identity-face-guide" />
              </div>
              <p className="pointer-events-none absolute inset-x-0 bottom-0 bg-black/55 px-3 py-2 text-center text-sm font-medium text-white" data-testid="identity-face-hint">{text.faceHint}</p>
            </div>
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
      </div>
      <p className="flex items-start gap-2 rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground"><ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> {text.privacy}</p>
      {error && <p role="alert" className="text-sm text-destructive" data-testid="identity-error">{error}</p>}
      {selfie && <Button type="submit" className="w-full" disabled={pending} data-testid="identity-selfie-send"><FileUp /> {pending ? text.sending : text.sendSelfie}</Button>}
    </form>
  );
}

const DOC_ACCEPT = "image/jpeg,image/png,image/webp,application/pdf";

/** A photo of the ID: a blue upload button (unlike the green Send button) that shows the chosen file. */
function DocFile({ name, label, button, change, required, testid }: { name: string; label: string; button: string; change: string; required?: boolean; testid: string }) {
  const [file, setFile] = useState<string | null>(null);
  return (
    <div className="text-sm">
      <span className="block">{label}</span>
      <label className={`mt-1 flex min-h-12 w-full cursor-pointer items-center gap-2 rounded-md px-4 py-2 font-medium focus-within:ring-2 focus-within:ring-ring ${
        file ? "border-2 border-info bg-info/10 text-foreground" : "bg-info text-white hover:bg-info/90"}`} data-testid={`${testid}-button`}>
        {file ? <CheckCircle2 className="size-5 shrink-0 text-info" aria-hidden /> : <ImageUp className="size-5 shrink-0" aria-hidden />}
        <span className="min-w-0 flex-1 truncate" data-testid={`${testid}-name`}>{file ?? button}</span>
        {file && <span className="shrink-0 text-xs text-info underline">{change}</span>}
        <input name={name} type="file" accept={DOC_ACCEPT} capture="environment" required={required} className="sr-only"
          onChange={(e) => setFile(e.currentTarget.files?.[0]?.name ?? null)} data-testid={testid} />
      </label>
    </div>
  );
}

/** Tomorrow as yyyy-mm-dd (local day): the earliest expiry date accepted. */
function tomorrow(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Step 2: the ID document (Fayda or passport) with its expiry date, sent and reviewed on its own. */
export function DocumentForm({ text }: { text: IdentityFormText }) {
  const router = useRouter();
  const [docType, setDocType] = useState<"fayda" | "passport">("fayda");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const submit = (form: HTMLFormElement) => {
    setError(null);
    const fd = new FormData(form);
    if (!String(fd.get("docNumber") ?? "").trim()) return setError(text.needNumber);
    // The expiry date is required and must be after today (the database checks the same).
    const expiry = String(fd.get("docExpiry") ?? "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expiry) || expiry < tomorrow()) return setError(text.needExpiry);
    const front = fd.get("front");
    const back = fd.get("back");
    if (!(front instanceof File) || front.size === 0) return setError(text.needFront);
    start(async () => {
      const out = new FormData();
      out.set("docType", String(fd.get("docType")));
      out.set("docNumber", String(fd.get("docNumber")));
      out.set("docExpiry", String(fd.get("docExpiry") ?? ""));
      const f = await shrink(front);
      if (!f) return setError(text.fileTooLarge);
      out.set("front", new File([f], f.type === "application/pdf" ? "front.pdf" : "front.jpg", { type: f.type }));
      if (back instanceof File && back.size > 0) {
        const b = await shrink(back);
        if (!b) return setError(text.fileTooLarge);
        out.set("back", new File([b], b.type === "application/pdf" ? "back.pdf" : "back.jpg", { type: b.type }));
      }
      const res = await submitIdentityDocument(out).catch(() => ({ ok: false as const, error: "unexpected" as const }));
      if (!res.ok) return setError(text.errors[res.error] ?? text.errors.unexpected);
      router.refresh();
    });
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(e.currentTarget); }} className="space-y-4" data-testid="identity-doc-form">
      <div className="space-y-3">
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
          <DateInput name="docExpiry" required min={tomorrow()} className={`${FIELD} min-w-0 max-w-full appearance-none`} data-testid="identity-doc-expiry" />
        </label>
        <p className="text-xs text-muted-foreground">{text.fileHelp}</p>
        <DocFile name="front" label={text.front} button={text.uploadFront} change={text.changeFile} required testid="identity-front" />
        {docType === "fayda" && <DocFile name="back" label={text.back} button={text.uploadBack} change={text.changeFile} testid="identity-back" />}
      </div>
      <p className="flex items-start gap-2 rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground"><ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> {text.privacy}</p>
      {error && <p role="alert" className="text-sm text-destructive" data-testid="identity-doc-error">{error}</p>}
      <Button type="submit" className="w-full" disabled={pending} data-testid="identity-doc-send"><FileUp /> {pending ? text.sending : text.sendDocument}</Button>
    </form>
  );
}
