/* eslint-disable @next/next/no-img-element */
export function PublicShell({ name, logoUrl, children }: { name: string; logoUrl: string | null; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-gray-50 px-4 py-10">
      <div className="mx-auto max-w-md">
        <div className="flex flex-col items-center mb-6">
          {logoUrl ? <img src={logoUrl} alt="" className="h-16 w-16 rounded-2xl object-contain bg-white shadow-sm" /> : <div className="h-16 w-16 rounded-2xl bg-gray-900 text-white grid place-items-center text-2xl font-semibold">{name.slice(0, 1).toUpperCase()}</div>}
          <h1 className="mt-3 text-xl font-semibold text-center">{name}</h1>
        </div>
        {children}
        <p className="text-center text-[11px] text-gray-400 mt-8">Powered by Zeno</p>
      </div>
    </div>
  );
}

export function NotAvailable({ what }: { what: string }) {
  return (
    <div className="min-h-screen grid place-items-center px-6 text-center">
      <div>
        <h1 className="text-lg font-semibold">{what} isn't available</h1>
        <p className="text-sm text-gray-500 mt-1">Check the link and try again.</p>
      </div>
    </div>
  );
}
