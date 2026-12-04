import type { Metadata } from 'next';
import '@fontsource-variable/inter';
import './globals.css';
export const metadata:Metadata={title:'RouteNote | Field visit CRM',description:'Log a stockout and follow-up after a retail visit'};
export default function RootLayout({children}:{children:React.ReactNode}) {
  return <html lang="en"><body>{children}</body></html>;
}
