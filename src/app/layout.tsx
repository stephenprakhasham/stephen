import type { Metadata } from "next";
import "./globals.css";

const SITE_URL = "https://yagagroup.vercel.app";
const SITE_NAME = "YAGA GROUP";
const SITE_DESCRIPTION = "YAGA GROUP - Three specialist divisions: YAGA MOBILES (mobile phones & accessories), YAGA GOLD & FASHION (jewellery & fashion), and YAGA DIGITAL NEXUS (digital marketing & technology services). Quality products, competitive prices, trusted service.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "YAGA GROUP | Mobile Phones, Jewellery & Digital Services",
    template: "%s | YAGA GROUP",
  },
  description: SITE_DESCRIPTION,
  keywords: [
    "YAGA GROUP",
    "YAGA MOBILES",
    "mobile phones",
    "smartphones",
    "mobile accessories",
    "chargers",
    "earphones",
    "YAGA GOLD FASHION",
    "jewellery",
    "fashion jewellery",
    "gold jewellery",
    "YAGA DIGITAL NEXUS",
    "digital marketing",
    "technology services",
    "web development",
    "SEO services",
  ],
  authors: [{ name: "YAGA GROUP" }],
  creator: "YAGA GROUP",
  publisher: "YAGA GROUP",
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  openGraph: {
    type: "website",
    locale: "en_IN",
    url: SITE_URL,
    siteName: SITE_NAME,
    title: "YAGA GROUP | Mobile Phones, Jewellery & Digital Services",
    description: SITE_DESCRIPTION,
    images: [
      {
        url: `${SITE_URL}/icon.svg`,
        width: 512,
        height: 512,
        alt: "YAGA GROUP Logo",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "YAGA GROUP | Mobile Phones, Jewellery & Digital Services",
    description: SITE_DESCRIPTION,
    images: [`${SITE_URL}/icon.svg`],
  },
  alternates: {
    canonical: SITE_URL,
  },
  category: "shopping",
  classification: "E-commerce",
  other: {
    "mobile-web-app-capable": "yes",
    "apple-mobile-web-app-status-bar-style": "default",
    "format-detection": "telephone=no",
  },
};

export function generateViewport() {
  return {
    width: "device-width",
    initialScale: 1,
    maximumScale: 5,
  };
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <link rel="icon" href="/icon.svg" type="image/svg+xml" />
        <link rel="apple-touch-icon" href="/icon.svg" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,100..900&family=DM+Mono:wght@400;500&family=Instrument+Sans:wght@400;500;600&display=swap"
        />
        <meta name="theme-color" content="#b18b50" />
        <meta name="msapplication-TileColor" content="#b18b50" />
        <script
          dangerouslySetInnerHTML={{
            __html:
              "!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','1155985870461154');var _eid=(typeof crypto!=='undefined'&&crypto.randomUUID)?crypto.randomUUID():('pv_'+Date.now()+'_'+Math.random().toString(36).slice(2,8));fbq('track','PageView',{},{eventID:_eid});try{var _ck=function(k){var m=document.cookie.match(new RegExp('(?:^|;\\\\s*)'+k+'=([^;]*)'));return m?decodeURIComponent(m[1]):undefined};fetch('/api/meta/capi',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({eventName:'PageView',eventId:_eid,eventSourceUrl:location.href,fbp:_ck('_fbp'),fbc:_ck('_fbc')}),keepalive:true}).catch(function(){})}catch(_){}",
          }}
        />
        <noscript>
          <img
            height="1"
            width="1"
            style={{ display: "none" }}
            src="https://www.facebook.com/tr?id=1155985870461154&ev=PageView&noscript=1"
          />
        </noscript>
      </head>
      <body>{children}</body>
    </html>
  );
}