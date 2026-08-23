import { Navigate, useParams } from "react-router-dom";

export default function LegacyEditRedirect() {
  const { postId } = useParams();
  return <Navigate to={`/conta/${encodeURIComponent(postId || "")}/editar`} replace />;
}
