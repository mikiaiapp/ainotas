// S13 Public share page. Server rendered, no account, read only, only what the link includes.
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { allow } from "@/lib/security";
import { loadShare } from "@/lib/share";

export const dynamic = "force-dynamic";

type Node = { text: string; children?: Node[] };
const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

function Tree({ node }: { node: Node }) {
  return (
    <li>
      {node.text}
      {node.children?.length ? <ul>{node.children.map((c, i) => <Tree key={i} node={c} />)}</ul> : null}
    </li>
  );
}

function Markdown({ md }: { md: string }) {
  // Minimal renderer for the "## heading" and "- bullet" format we generate. Text is rendered as text, never as HTML.
  const blocks: React.ReactNode[] = [];
  let bullets: string[] = [];
  const flush = (k: number) => { if (bullets.length) { blocks.push(<ul key={`u${k}`}>{bullets.map((b, i) => <li key={i}>{b}</li>)}</ul>); bullets = []; } };
  md.split("\n").forEach((line, i) => {
    if (line.startsWith("## ")) { flush(i); blocks.push(<h2 key={i} style={{ fontSize: 20 }}>{line.slice(3)}</h2>); }
    else if (line.startsWith("- ")) bullets.push(line.slice(2));
  });
  flush(999);
  return <>{blocks}</>;
}

export default async function SharePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ip = ((await headers()).get("x-forwarded-for") ?? "local").split(",")[0].trim();
  if (!allow(`page:${ip}`, 120, 60_000)) notFound();
  const s = loadShare(token);
  if (!s) notFound();
  const name = new Map(s.speakers.map((x) => [x.id, x.display_name ?? x.label]));

  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: 16 }}>
      <h1 style={{ fontSize: 28, lineHeight: "34px" }}>{s.title}</h1>
      <p style={{ color: "var(--color-text-muted)" }}>
        {new Date(s.startedAt).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" })}
        {s.durationS ? ` · ${mmss(s.durationS * 1000)}` : ""}
      </p>

      {s.hasAudio && <audio controls preload="none" src={`/api/s/${token}/audio`} style={{ width: "100%" }} />}

      {s.summaryMd && <section><Markdown md={s.summaryMd} /></section>}
      {s.ideas.length > 0 && (
        <section><h2 style={{ fontSize: 20 }}>Ideas principales</h2><ul>{s.ideas.map((k, i) => <li key={i}>{k.text}</li>)}</ul></section>
      )}
      {s.mindMap ? <section><h2 style={{ fontSize: 20 }}>Mapa mental</h2><ul><Tree node={s.mindMap as Node} /></ul></section> : null}
      {s.tasks.length > 0 && (
        <section>
          <h2 style={{ fontSize: 20 }}>Tareas</h2>
          <ul>{s.tasks.map((t, i) => (
            <li key={i}>{t.done ? "✓ " : ""}{t.text}{t.speaker_id ? ` (${name.get(t.speaker_id) ?? ""})` : ""}{t.due_on ? ` · para el ${t.due_on}` : ""}</li>
          ))}</ul>
        </section>
      )}
      {s.segments.length > 0 && (
        <section>
          <h2 style={{ fontSize: 20 }}>Transcripción</h2>
          {s.segments.map((g) => (
            <p key={g.id}><span style={{ color: "var(--color-text-muted)", fontSize: 12 }}>{mmss(g.start_ms)} </span><strong>{name.get(g.speaker_id ?? "") ?? "Hablante"}</strong>: {g.text}</p>
          ))}
        </section>
      )}
      <footer style={{ color: "var(--color-text-muted)", fontSize: 14, marginTop: 32 }}>Contenido compartido en modo solo lectura.</footer>
    </main>
  );
}
