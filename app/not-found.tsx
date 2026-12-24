import Link from "next/link";
export default function NotFound() { return <div className="narrow pt-16"><h1>That page isn’t here</h1><p className="mt-4">It may have sold or been taken down.</p><p className="mt-6"><Link className="btn go" href="/">See what’s for sale</Link></p></div>; }
