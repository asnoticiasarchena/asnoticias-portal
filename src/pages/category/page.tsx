import { Navigate, useParams } from 'react-router-dom';
import { categories } from '@/mocks/newsData';

export default function CategoryPage() {
  const { slug = '' } = useParams<{ slug: string }>();
  const validCategory = categories.some((category) => category.slug === slug);
  const target = validCategory ? `/?categoria=${encodeURIComponent(slug)}#noticias` : '/#noticias';

  return <Navigate to={target} replace />;
}
