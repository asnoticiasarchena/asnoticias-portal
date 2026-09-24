export const config = {
  runtime: "edge",
};

const BUCKET_MEDIA_PREFIX: Record<string, string> = {
  "post-images": "image/",
  "post-videos": "video/",
};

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

  const expectedPrefix = BUCKET_MEDIA_PREFIX[bucket];
  if (!expectedPrefix || !objectPath || objectPath.includes("..") || objectPath.includes("\\")) {
    return new Response("Arquivo nao encontrado", { status: 404 });
  }

  const supabaseUrl = process.env.VITE_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  if (!supabaseUrl) {
    return new Response("Arquivo indisponivel", { status: 503 });
  }

  const storageUrl = `${supabaseUrl.replace(/\/$/, "")}/storage/v1/object/public/${encodeURIComponent(bucket)}/${encodeStoragePath(objectPath)}`;
  const range = request.headers.get("Range");
  const upstream = await fetch(storageUrl, {
    cache: "force-cache",
    headers: {
      Accept: expectedPrefix === "video/" ? "video/mp4,video/*,*/*" : "image/avif,image/webp,image/png,image/jpeg,image/*,*/*",
      ...(range ? { Range: range } : {}),
    },
  });
  const contentType = upstream.headers.get("Content-Type") || "application/octet-stream";

  if (!upstream.ok || !contentType.toLowerCase().startsWith(expectedPrefix)) {
    return new Response("Arquivo nao encontrado", {
      status: upstream.status === 404 ? 404 : 502,
      headers: {
        "Cache-Control": upstream.status === 404 ? "public, max-age=3600, s-maxage=3600" : "public, max-age=60, s-maxage=60",
      },
    });
  }

  const responseHeaders = new Headers({
    "Content-Type": contentType,
    "Cache-Control": "public, max-age=31536000, s-maxage=31536000, stale-while-revalidate=604800, immutable",
    "Access-Control-Allow-Origin": "*",
    "X-Content-Type-Options": "nosniff",
  });
  for (const header of ["Accept-Ranges", "Content-Length", "Content-Range", "ETag", "Last-Modified"]) {
    const value = upstream.headers.get(header);
    if (value) responseHeaders.set(header, value);
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  });
}
