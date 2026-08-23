export const config = {
  runtime: "edge",
};

const ALLOWED_BUCKETS = new Set(["post-images"]);

function encodeStoragePath(value: string) {
  return value
    .split("/")
    .filter(Boolean)
    .map((part) => encodeURIComponent(part))
    .join("/");
}

export default async function handler(request: Request) {
  const url = new URL(request.url);
  const bucket = url.searchParams.get("bucket") || "";
  const objectPath = url.searchParams.get("path") || "";

  if (!ALLOWED_BUCKETS.has(bucket) || !objectPath || objectPath.includes("..") || objectPath.includes("\\")) {
    return new Response("Imagem nao encontrada", { status: 404 });
  }

  const supabaseUrl = process.env.VITE_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  if (!supabaseUrl) {
    return new Response("Imagem indisponivel", { status: 503 });
  }

  const imageUrl = `${supabaseUrl.replace(/\/$/, "")}/storage/v1/object/public/${encodeURIComponent(bucket)}/${encodeStoragePath(objectPath)}`;
  const upstream = await fetch(imageUrl, {
    headers: { Accept: "image/avif,image/webp,image/png,image/jpeg,image/*,*/*" },
  });
  const contentType = upstream.headers.get("Content-Type") || "application/octet-stream";

  if (!upstream.ok || !contentType.toLowerCase().startsWith("image/")) {
    return new Response("Imagem nao encontrada", { status: upstream.status === 404 ? 404 : 502 });
  }

  return new Response(upstream.body, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
      "Access-Control-Allow-Origin": "*",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
