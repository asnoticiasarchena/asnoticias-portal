import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import type { DatabasePost } from '@/lib/postMapper';

interface PostActionsMenuProps {
  post: DatabasePost;
  canPublish: boolean;
  canDelete: boolean;
  showReviewActions: boolean;
  getPostPath: (post: Pick<DatabasePost, 'slug' | 'title'>) => string;
  onApprove: (post: DatabasePost) => void;
  onReject: (post: DatabasePost) => void;
  onPublishNow: (post: DatabasePost) => void;
  onEdit: (post: DatabasePost) => void;
  onDelete: (post: DatabasePost) => void;
  onDownloadPromotionKit: (post: DatabasePost) => void;
  onOpenCopyLinkDialog: (post: DatabasePost) => void;
  onOpenSocialMedia: (post: DatabasePost) => void;
}

export default function PostActionsMenu({
  post,
  canPublish,
  canDelete,
  showReviewActions,
  getPostPath,
  onApprove,
  onReject,
  onPublishNow,
  onEdit,
  onDelete,
  onDownloadPromotionKit,
  onOpenCopyLinkDialog,
  onOpenSocialMedia,
}: PostActionsMenuProps) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const previewPath = `/preview/${encodeURIComponent(post.slug || post.id)}`;
  const canReview = showReviewActions && canPublish;
  const canPublishNow = canPublish && ['draft', 'scheduled'].includes(post.status);

  const updatePosition = useCallback(() => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;

    const menuWidth = 232;
    const menuHeight = 285 + (post.status === 'published' ? 41 : 0) + (canReview ? 82 : 0) + (canPublishNow ? 41 : 0);
    const viewportPadding = 12;
    const preferredTop = rect.bottom + 8;
    const top = preferredTop + menuHeight > window.innerHeight
      ? Math.max(viewportPadding, rect.top - menuHeight - 8)
      : Math.max(viewportPadding, preferredTop);
    const left = Math.min(
      Math.max(viewportPadding, rect.right - menuWidth),
      window.innerWidth - menuWidth - viewportPadding,
    );

    setPosition({ top, left });
  }, [canPublishNow, canReview, post.status]);

  const close = () => setOpen(false);
  const toggle = () => {
    updatePosition();
    setOpen((current) => {
      window.dispatchEvent(new CustomEvent('Formi:close-post-actions-menu'));
      return !current;
    });
  };

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      close();
    };
    const handleClose = () => close();
    updatePosition();

    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('Formi:close-post-actions-menu', handleClose);
    window.addEventListener('resize', handleClose);
    window.addEventListener('scroll', handleClose, true);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('Formi:close-post-actions-menu', handleClose);
      window.removeEventListener('resize', handleClose);
      window.removeEventListener('scroll', handleClose, true);
    };
  }, [open, updatePosition]);

  return (
    <div className="relative inline-flex">
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        className="flex h-9 w-9 items-center justify-center rounded-full border border-background-200 bg-background-50 text-foreground-600 hover:border-accent-500 hover:text-accent-700"
        aria-label="Abrir ações"
        aria-expanded={open}
      >
        <i className="ri-more-2-fill" />
      </button>
      {open && createPortal(
        <div
          ref={menuRef}
          className="fixed w-[232px] overflow-hidden rounded-lg border border-background-200 bg-background-50 text-left shadow-2xl"
          style={{ top: position.top, left: position.left, zIndex: 2147483647 }}
        >
          {canReview && (
            <>
              <button type="button" onClick={() => { close(); onApprove(post); }} className="flex w-full items-center gap-2 whitespace-nowrap px-3 py-2.5 text-sm font-medium text-emerald-700 hover:bg-emerald-50">
                <i className="ri-check-line" />
                Aprovar
              </button>
              <button type="button" onClick={() => { close(); onReject(post); }} className="flex w-full items-center gap-2 whitespace-nowrap px-3 py-2.5 text-sm font-medium text-red-700 hover:bg-red-50">
                <i className="ri-close-line" />
                Rejeitar
              </button>
            </>
          )}
          {canPublishNow && (
            <button type="button" onClick={() => { close(); onPublishNow(post); }} className="flex w-full items-center gap-2 whitespace-nowrap px-3 py-2.5 text-sm font-medium text-emerald-700 hover:bg-emerald-50">
              <i className="ri-send-plane-2-line" />
              Publicar ahora
            </button>
          )}
          {post.status === 'published' && (
            <Link to={getPostPath(post)} target="_blank" onClick={close} className="flex items-center gap-2 whitespace-nowrap px-3 py-2.5 text-sm font-medium text-foreground-700 hover:bg-background-100">
              <i className="ri-eye-line" />
              Ver post
            </Link>
          )}
          {post.status !== 'published' && (
            <Link to={previewPath} target="_blank" onClick={close} className="flex items-center gap-2 whitespace-nowrap px-3 py-2.5 text-sm font-medium text-foreground-700 hover:bg-background-100">
              <i className="ri-eye-line" />
              Vista previa
            </Link>
          )}
          <button type="button" onClick={() => { close(); onDownloadPromotionKit(post); }} className="flex w-full items-center gap-2 whitespace-nowrap px-3 py-2.5 text-sm font-medium text-foreground-700 hover:bg-background-100">
            <i className="ri-download-cloud-2-line" />
            Divulgación
          </button>
          {post.status === 'published' && (
            <>
              <div className="my-1 border-t border-background-200" />
              <button type="button" onClick={() => { close(); onOpenCopyLinkDialog(post); }} className="flex w-full items-center gap-2 whitespace-nowrap px-3 py-2.5 text-sm font-medium text-foreground-700 hover:bg-background-100">
                <i className="ri-link-m" />
                Copiar enlace
              </button>
              <button type="button" onClick={() => { close(); onOpenSocialMedia(post); }} className="flex w-full items-center gap-2 whitespace-nowrap px-3 py-2.5 text-sm font-medium text-foreground-700 hover:bg-background-100">
                <i className="ri-share-circle-line" />
                Social media
              </button>
            </>
          )}
          <button type="button" onClick={() => { close(); onEdit(post); }} className="flex w-full items-center gap-2 whitespace-nowrap px-3 py-2.5 text-sm font-medium text-foreground-700 hover:bg-background-100">
            <i className="ri-edit-line" />
            Editar
          </button>
          {canDelete && (
            <button type="button" onClick={() => { close(); onDelete(post); }} className="flex w-full items-center gap-2 whitespace-nowrap px-3 py-2.5 text-sm font-medium text-red-700 hover:bg-red-50">
              <i className="ri-delete-bin-line" />
              Apagar
            </button>
          )}
        </div>,
        document.body,
      )}
    </div>
  );
}
