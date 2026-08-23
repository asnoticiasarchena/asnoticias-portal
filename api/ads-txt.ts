export const config = {
  runtime: "edge",
};

function getPublisherId() {
  const rawValue = process.env.GOOGLE_ADSENSE_PUBLISHER_ID || process.env.VITE_GOOGLE_ADSENSE_CLIENT || "ca-pub-3731220612136965";
  const match = rawValue.match(/(?:ca-)?pub-\d{8,}/);
  return match?.[0]?.replace(/^ca-/, "") || "";
}

export default function handler() {
  const publisherId = getPublisherId();

  return new Response(
    publisherId
      ? `google.com, ${publisherId}, DIRECT, f08c47fec0942fa0\n`
      : "# Google AdSense publisher ID not configured.\n",
    {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "public, max-age=3600",
      },
    },
  );
}
