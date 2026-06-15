type Props = {
  id: string;
  data: Record<string, unknown> | Record<string, unknown>[];
};

/** Server-only JSON-LD for SEO — use a native script tag, not next/script. */
export default function JsonLd({ id, data }: Props) {
  return (
    <script
      id={id}
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }}
    />
  );
}
