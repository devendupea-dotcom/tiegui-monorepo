import Script from "next/script";

const ENABLE_ANALYTICS = process.env.NEXT_PUBLIC_ENABLE_ANALYTICS === "true";
const GA4_MEASUREMENT_ID = process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID;
const META_PIXEL_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID;

export default function AnalyticsScripts() {
  return (
    <>
      <Script id="tiegui-attribution-capture" strategy="afterInteractive">
        {`(function(){
try {
  var keys = ["utm_source","utm_medium","utm_campaign","utm_content","utm_term","gclid","fbclid","msclkid","ttclid"];
  var params = new URLSearchParams(window.location.search);
  var current = {};
  keys.forEach(function(key){
    var value = params.get(key);
    if (value) current[key] = value;
  });
  current.landing_page = window.location.pathname + window.location.search;
  if (document.referrer) current.referrer = document.referrer;
  var stored = {};
  try { stored = JSON.parse(window.sessionStorage.getItem("tiegui_attribution") || "{}") || {}; } catch (_) {}
  window.sessionStorage.setItem("tiegui_attribution", JSON.stringify(Object.assign({}, stored, current)));
} catch (_) {}
})();`}
      </Script>

      {GA4_MEASUREMENT_ID ? (
        ENABLE_ANALYTICS ? (
          <Script
            async
            src={`https://www.googletagmanager.com/gtag/js?id=${GA4_MEASUREMENT_ID}`}
          />
        ) : null
      ) : null}
      {GA4_MEASUREMENT_ID && ENABLE_ANALYTICS ? (
        <Script id="ga4-init" strategy="afterInteractive">
          {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', '${GA4_MEASUREMENT_ID}');`}
        </Script>
      ) : null}

      {META_PIXEL_ID && ENABLE_ANALYTICS ? (
        <Script id="meta-pixel-init" strategy="afterInteractive">
          {`!function(f,b,e,v,n,t,s){
if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};
if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];
s.parentNode.insertBefore(t,s)}(window, document,'script',
'https://connect.facebook.net/en_US/fbevents.js');
fbq('init', '${META_PIXEL_ID}');
fbq('track', 'PageView');`}
        </Script>
      ) : null}
    </>
  );
}
