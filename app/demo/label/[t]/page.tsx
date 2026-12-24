import { notFound } from "next/navigation";
import { DEMO } from "@/lib/server/mode";
export default async function Page({ params }: { params: Promise<{ t: string }> }) { if (!DEMO) notFound(); return <div className="narrow pt-10"><div className="mx-auto max-w-sm border-4 border-ink p-6 text-center"><p className="font-head text-3xl font-extrabold">SAMPLE LABEL</p><p>Not valid for mailing</p><p className="my-8 font-head text-2xl">{(await params).t}</p></div></div>; }
