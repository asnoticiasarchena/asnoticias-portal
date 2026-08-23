import type { MouseEvent } from 'react';
import type { NewsItem } from '@/mocks/newsData';
import { useEditorialAccess } from '@/hooks/useEditorialAccess';

interface EditorialEditLinkProps {
  news: Pick<NewsItem, 'id' | 'slug' | 'title'>;
  variant?: 'image' | 'inline';
}

function getEditPath(news: Pick<NewsItem, 'id' | 'slug'>) {
  return `/conta/${encodeURIComponent(news.slug || news.id)}/editar`;
}

export default function EditorialEditLink({ news, variant = 'image' }: EditorialEditLinkProps) {
  const canEdit = useEditorialAccess();
  if (!canEdit) return null;

  const openEditor = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    window.location.assign(getEditPath(news));
  };

  if (variant === 'inline') {
    return (
      <button
        type="button"
        onClick={openEditor}
        className="inline-flex items-center gap-1 text-xs font-semibold text-accent-600 hover:text-accent-800"
        aria-label={`Editar ${news.title}`}
      >
        <i className="ri-pencil-line"></i>
        Editar
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={openEditor}
      className="absolute top-3 right-3 z-20 w-9 h-9 rounded-full bg-background-50/95 text-foreground-900 border border-background-200/70 shadow-sm flex items-center justify-center hover:bg-accent-500 hover:text-background-50 transition-colors"
      aria-label={`Editar ${news.title}`}
      title="Editar notícia"
    >
      <i className="ri-pencil-line"></i>
    </button>
  );
}
