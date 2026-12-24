import type { Metadata } from "next";
import credits from "@/lib/photo-credits.json";
import { DEMO } from "@/lib/server/mode";
export const metadata: Metadata = { title: "Photo credits" };
export default function Page() {
  return <div className="narrow pt-8"><h1>Photo credits</h1><p className="mt-3">These photos are used under the <a href="https://creativecommons.org/licenses/by/2.0/">Creative Commons Attribution 2.0 licence</a>. All were resized.{DEMO && " The items in the demo aren’t really for sale, and the photographers have nothing to do with this site."}</p>
    <ul className="rows mt-5">{credits.filter((c) => DEMO || c.file === "dock").map((c) => <li key={c.file} className="flex items-center gap-4"><img src={c.file === "dock" ? "/dock.jpg" : `/samples/${c.file}.jpg`} alt="" className="size-16 object-cover" /><span><a href={c.url}>{c.title}</a> by {c.by}{c.cropped && ", cropped"}</span></li>)}</ul></div>;
}
