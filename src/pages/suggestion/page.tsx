import { useState } from 'react';
import Navbar from '@/components/feature/Navbar';
import Footer from '@/pages/home/components/Footer';
import { useSEO } from '@/hooks/useSEO';
import { supabase } from '@/lib/supabase';

type SubmitState = 'idle' | 'sending' | 'sent' | 'error';
type PublicAttachment = { url: string; name: string; kind: string };

export default function SuggestionPage() {
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [referenceUrl, setReferenceUrl] = useState('');
  const [message, setMessage] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [attachments, setAttachments] = useState<PublicAttachment[]>([]);
  const [status, setStatus] = useState<SubmitState>('idle');
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);

  useSEO({
    title: 'Sugerir pauta',
    description: 'Envía una pista, historia local o material de referencia a la redacción de AS Noticias.',
    canonicalUrl: 'https://asnoticias.es/sugerir-pauta',
  });

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setStatus('sending');
    setError('');
    try {
      const response = await fetch('/api/editorial-suggestion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'public_suggestion',
          name: isAnonymous ? '' : name.trim(),
          contact: isAnonymous ? '' : contact.trim(),
          isAnonymous,
          referenceUrl: referenceUrl.trim(),
          message: message.trim(),
          attachmentUrls: attachments.map((item) => item.url),
          attachmentNames: attachments.map((item) => item.name),
          attachmentKinds: attachments.map((item) => item.kind),
        }),
      });
      const payload = await response.json().catch(() => null) as { ok?: boolean; error?: string } | null;
      if (!response.ok || payload?.ok === false) {
        throw new Error(payload?.error || 'No se pudo enviar la sugerencia.');
      }
      setStatus('sent');
      setName('');
      setContact('');
      setIsAnonymous(false);
      setReferenceUrl('');
      setMessage('');
      setAttachments([]);
    } catch (submitError) {
      setStatus('error');
      setError(submitError instanceof Error ? submitError.message : 'No se pudo enviar la sugerencia.');
    }
  };

  const uploadFiles = async (files: FileList | null) => {
    const selected = Array.from(files || []);
    if (!selected.length) return;
    setUploading(true);
    setError('');
    try {
      const uploaded: PublicAttachment[] = [];
      for (const file of selected) {
        const response = await fetch('/api/editorial-suggestion', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'create_public_suggestion_upload',
            fileName: file.name,
            contentType: file.type || 'application/octet-stream',
          }),
        });
        const payload = await response.json().catch(() => null) as { ok?: boolean; bucket?: string; path?: string; token?: string; publicUrl?: string; error?: string } | null;
        if (!response.ok || !payload?.ok || !payload.bucket || !payload.path || !payload.token || !payload.publicUrl) {
          throw new Error(payload?.error || 'No se pudo preparar el archivo.');
        }
        const { error: uploadError } = await supabase.storage
          .from(payload.bucket)
          .uploadToSignedUrl(payload.path, payload.token, file, {
            contentType: file.type || 'application/octet-stream',
          });
        if (uploadError) throw uploadError;
        uploaded.push({ url: payload.publicUrl, name: file.name, kind: file.type || 'archivo' });
      }
      setAttachments((current) => [...current, ...uploaded]);
    } catch (uploadError) {
      setStatus('error');
      setError(uploadError instanceof Error ? uploadError.message : 'No se pudo subir el archivo.');
    } finally {
      setUploading(false);
    }
  };

  const removeAttachment = async (index: number) => {
    const attachment = attachments[index];
    if (!attachment) return;
    setAttachments((current) => current.filter((_, itemIndex) => itemIndex !== index));
    await fetch('/api/editorial-suggestion', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'delete_public_suggestion_upload', url: attachment.url }),
    }).catch(() => null);
  };

  return (
    <div className="min-h-screen bg-background-50">
      <header><Navbar /></header>
      <main className="px-4 pb-16 pt-28 md:px-6">
        <section className="mx-auto grid max-w-[1120px] gap-8 lg:grid-cols-[0.9fr_1.1fr] lg:items-start">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-[#087ea4]">AS Noticias escucha</p>
            <h1 className="mt-3 font-heading text-4xl font-bold leading-tight text-foreground-950 md:text-5xl">
              Sugerir pauta
            </h1>
            <p className="mt-4 max-w-xl text-base leading-7 text-foreground-600">
              Si has visto una noticia, un aviso vecinal, una agenda local o una historia que merece contarse, envíanos los datos. La redacción revisará la información antes de publicarla.
            </p>
          </div>

          <form onSubmit={submit} className="bg-transparent">
            <label className="mb-5 flex items-center justify-between gap-4 rounded-lg border border-background-200 bg-white px-4 py-3">
              <span>
                <span className="block text-sm font-bold text-foreground-900">Enviar como anónimo</span>
                <span className="block text-xs leading-5 text-foreground-500">No guardaremos tu nombre ni email en esta pauta.</span>
              </span>
              <input type="checkbox" checked={isAnonymous} onChange={(event) => setIsAnonymous(event.target.checked)} className="h-5 w-5 accent-[#087ea4]" />
            </label>
            {!isAnonymous && (
              <div className="grid gap-4 sm:grid-cols-2">
                <label>
                  <span className="mb-1.5 block text-xs font-semibold text-foreground-600">Nombre</span>
                  <input value={name} onChange={(event) => setName(event.target.value)} className="h-11 w-full rounded-md border border-background-200 px-3 text-sm outline-none focus:border-[#087ea4]" placeholder="Tu nombre" />
                </label>
                <label>
                  <span className="mb-1.5 block text-xs font-semibold text-foreground-600">Email</span>
                  <input type="email" value={contact} onChange={(event) => setContact(event.target.value)} className="h-11 w-full rounded-md border border-background-200 px-3 text-sm outline-none focus:border-[#087ea4]" placeholder="tu@email.com" />
                </label>
              </div>
            )}
            <label className="mt-4 block">
              <span className="mb-1.5 block text-xs font-semibold text-foreground-600">Pauta</span>
              <textarea value={message} onChange={(event) => setMessage(event.target.value)} rows={8} required className="w-full resize-y rounded-md border border-background-200 px-3 py-3 text-sm leading-6 outline-none focus:border-[#087ea4]" placeholder="Cuéntanos qué pasó, dónde, cuándo, quién está implicado y por qué es importante." />
            </label>
            <div className="mt-4">
              <div className="flex items-center gap-3">
                <label className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-md border border-background-200 bg-white px-4 text-sm font-bold text-foreground-700 transition hover:border-[#087ea4] hover:text-[#087ea4]">
                  <i className={uploading ? 'ri-loader-4-line animate-spin' : 'ri-attachment-2'} />
                  Anexar mídia
                  <input type="file" multiple accept="image/*,video/*" disabled={uploading || status === 'sending'} onChange={(event) => void uploadFiles(event.target.files)} className="sr-only" />
                </label>
                <span className="text-xs text-foreground-500">Imágenes o vídeos, sin límite en el formulario.</span>
              </div>
              {attachments.length > 0 && (
                <div className="-mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-1">
                  {attachments.map((attachment, index) => (
                    <span key={`${attachment.url}-${index}`} className="inline-flex h-9 max-w-[260px] shrink-0 items-center gap-2 rounded-full bg-white px-3 text-xs font-bold text-foreground-700 ring-1 ring-background-200">
                      <i className={attachment.kind.startsWith('video/') ? 'ri-video-line text-[#087ea4]' : 'ri-image-line text-[#087ea4]'} />
                      <span className="truncate">{attachment.name}</span>
                      <button type="button" onClick={() => void removeAttachment(index)} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-foreground-500 hover:bg-background-100 hover:text-red-600" aria-label="Quitar archivo">
                        <i className="ri-close-line" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
            <label className="mt-4 block">
              <span className="mb-1.5 block text-xs font-semibold text-foreground-600">Link de referencia <span className="font-normal text-foreground-400">(opcional)</span></span>
              <input value={referenceUrl} onChange={(event) => setReferenceUrl(event.target.value)} className="h-11 w-full rounded-md border border-background-200 px-3 text-sm outline-none focus:border-[#087ea4]" placeholder="https://..." />
            </label>
            {status === 'sent' && <p className="mt-4 rounded-md bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-700">Sugerencia enviada. Gracias por avisar.</p>}
            {status === 'error' && <p className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{error}</p>}
            <button type="submit" disabled={status === 'sending'} className="mt-5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-[#087ea4] px-5 text-sm font-bold text-white transition hover:bg-[#066a8c] disabled:opacity-60 sm:w-auto">
              {status === 'sending' && <i className="ri-loader-4-line animate-spin" />}
              Enviar sugerencia
            </button>
          </form>
        </section>
      </main>
      <Footer hideSuggestionCta />
    </div>
  );
}
