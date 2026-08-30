import { useState } from 'react';
import Navbar from '@/components/feature/Navbar';
import Footer from '@/pages/home/components/Footer';
import { useSEO } from '@/hooks/useSEO';

type SubmitState = 'idle' | 'sending' | 'sent' | 'error';

export default function SuggestionPage() {
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [referenceUrl, setReferenceUrl] = useState('');
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState<SubmitState>('idle');
  const [error, setError] = useState('');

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
          name: name.trim(),
          contact: contact.trim(),
          referenceUrl: referenceUrl.trim(),
          message: message.trim(),
        }),
      });
      const payload = await response.json().catch(() => null) as { ok?: boolean; error?: string } | null;
      if (!response.ok || payload?.ok === false) {
        throw new Error(payload?.error || 'No se pudo enviar la sugerencia.');
      }
      setStatus('sent');
      setName('');
      setContact('');
      setReferenceUrl('');
      setMessage('');
    } catch (submitError) {
      setStatus('error');
      setError(submitError instanceof Error ? submitError.message : 'No se pudo enviar la sugerencia.');
    }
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

          <form onSubmit={submit} className="rounded-xl border border-background-200 bg-white p-5 shadow-sm md:p-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <label>
                <span className="mb-1.5 block text-xs font-semibold text-foreground-600">Nombre</span>
                <input value={name} onChange={(event) => setName(event.target.value)} className="h-11 w-full rounded-md border border-background-200 px-3 text-sm outline-none focus:border-[#087ea4]" placeholder="Tu nombre" />
              </label>
              <label>
                <span className="mb-1.5 block text-xs font-semibold text-foreground-600">Contacto</span>
                <input value={contact} onChange={(event) => setContact(event.target.value)} className="h-11 w-full rounded-md border border-background-200 px-3 text-sm outline-none focus:border-[#087ea4]" placeholder="Email, teléfono o Instagram" />
              </label>
            </div>
            <label className="mt-4 block">
              <span className="mb-1.5 block text-xs font-semibold text-foreground-600">Link de referencia</span>
              <input value={referenceUrl} onChange={(event) => setReferenceUrl(event.target.value)} className="h-11 w-full rounded-md border border-background-200 px-3 text-sm outline-none focus:border-[#087ea4]" placeholder="https://..." />
            </label>
            <label className="mt-4 block">
              <span className="mb-1.5 block text-xs font-semibold text-foreground-600">Pauta</span>
              <textarea value={message} onChange={(event) => setMessage(event.target.value)} rows={8} required className="w-full resize-y rounded-md border border-background-200 px-3 py-3 text-sm leading-6 outline-none focus:border-[#087ea4]" placeholder="Cuéntanos qué pasó, dónde, cuándo, quién está implicado y por qué es importante." />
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
      <Footer />
    </div>
  );
}
