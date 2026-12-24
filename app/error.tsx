"use client";
export default function Error({ reset }: { reset: () => void }) { return <div className="narrow pt-16"><h1>Something went wrong</h1><p className="mt-4">It’s on our side. If you were paying, check Orders before trying again.</p><p className="mt-6 flex gap-3"><button className="btn go" onClick={reset}>Try again</button><a className="btn alt" href="/orders">Orders</a></p></div>; }
