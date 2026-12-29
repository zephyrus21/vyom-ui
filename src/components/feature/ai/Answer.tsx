import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

// Text made by a model that read names and notes typed by people. So no picture and no link: either could carry the
// shop's figures to another site. HTML is shown as text (react-markdown's own rule).
const PARTS: Components = {
  a: ({ children }) => <>{children}</>,
  img: () => null,
  table: ({ children }) => (
    <div className="my-3 overflow-x-auto rounded-xl ring-1 ring-line" tabIndex={0} role="group" aria-label="Table">
      <table className="num w-full border-collapse text-[14.5px] [overflow-wrap:normal]">{children}</table>
    </div>
  ),
  th: ({ children, style }) => <th style={style} className="whitespace-nowrap bg-surface px-3 py-2 text-left font-medium text-ink-muted">{children}</th>,
  td: ({ children, style }) => <td style={style} className="border-t border-line-soft px-3 py-2 align-top">{children}</td>,
};
const PLUGINS = [remarkGfm];

export function Answer({ text }: { text: string }) {
  return (
    <div className="text-[15.5px] leading-relaxed [overflow-wrap:anywhere] [&>*+*]:mt-3 [&>*:first-child]:mt-0 [&_blockquote]:border-l-[3px] [&_blockquote]:border-line [&_blockquote]:pl-3 [&_code]:rounded [&_code]:bg-ink/5 [&_code]:px-1 [&_h1]:text-lg [&_h1]:font-semibold [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:font-semibold [&_li+li]:mt-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_pre]:whitespace-pre-wrap [&_pre]:rounded-xl [&_pre]:bg-ink/5 [&_pre]:p-3 [&_pre_code]:bg-transparent [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-5">
      <Markdown remarkPlugins={PLUGINS} components={PARTS}>
        {text}
      </Markdown>
    </div>
  );
}
