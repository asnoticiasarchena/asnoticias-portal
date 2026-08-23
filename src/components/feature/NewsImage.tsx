import { useState, type ImgHTMLAttributes } from 'react';
import { hasUsableNewsImage } from '@/lib/newsImages';

type NewsImageProps = Omit<ImgHTMLAttributes<HTMLImageElement>, 'alt' | 'src'> & {
  alt?: string;
  fallbackClassName?: string;
  iconClassName?: string;
  src?: string | null;
};

function getOptimizedNewsImageUrl(src: string) {
  try {
    const url = new URL(src);
    if (url.searchParams.get('quality')) url.searchParams.delete('quality');
    if (url.searchParams.get('height')) url.searchParams.delete('height');
    if (url.searchParams.get('resize')) url.searchParams.delete('resize');
    if (url.searchParams.get('width')) url.searchParams.delete('width');
    return url.toString();
  } catch {
    return src;
  }
}

export default function NewsImage({
  alt = 'Imagen de la noticia',
  className = '',
  fallbackClassName = '',
  iconClassName = 'text-2xl',
  onError,
  src,
  ...props
}: NewsImageProps) {
  const [failed, setFailed] = useState(false);
  const [useOptimized, setUseOptimized] = useState(true);
  const imageUrl = String(src || '').trim();
  const optimizedUrl = getOptimizedNewsImageUrl(imageUrl);

  if (!hasUsableNewsImage(imageUrl) || failed) {
    return (
      <div
        aria-label={alt ? `Sin imagen: ${alt}` : 'Sin imagen de la noticia'}
        className={`flex items-center justify-center bg-background-100 text-foreground-400 ${className} ${fallbackClassName}`}
        role="img"
      >
        <i className={`ri-image-line ${iconClassName}`} aria-hidden="true" />
      </div>
    );
  }

  return (
    <img
      {...props}
      alt={alt}
      className={className}
      onError={(event) => {
        onError?.(event);
        if (useOptimized && optimizedUrl !== imageUrl) {
          setUseOptimized(false);
          return;
        }
        setFailed(true);
      }}
      src={useOptimized ? optimizedUrl : imageUrl}
    />
  );
}
