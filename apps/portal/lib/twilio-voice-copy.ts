function escapeTwiml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("\"", "&quot;")
    .replaceAll("'", "&apos;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function twimlResponse(body: string) {
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`, {
    status: 200,
    headers: {
      "content-type": "text/xml; charset=utf-8",
    },
  });
}

function normalizeVoiceBusinessName(value: string | null | undefined): string | null {
  const trimmed = typeof value === "string" ? value.trim() : "";
  return trimmed ? trimmed : null;
}

export function buildForwardDialTwiml(input: {
  afterCallUrl: string;
  forwardingNumber: string;
  timeoutSeconds: number;
  callerId?: string | null;
  officeScreenUrl?: string;
}) {
  const attributes = [
    `timeout="${Math.max(1, Math.min(60, Math.floor(input.timeoutSeconds || 0) || 20))}"`,
    `action="${escapeTwiml(input.afterCallUrl)}"`,
    'method="POST"',
    'answerOnBridge="true"',
  ];

  if (input.callerId?.trim()) {
    attributes.push(`callerId="${escapeTwiml(input.callerId)}"`);
  }

  const number = escapeTwiml(input.forwardingNumber);
  return twimlResponse(
    `<Dial ${attributes.join(" ")}>${input.officeScreenUrl
      ? `<Number url="${escapeTwiml(input.officeScreenUrl)}" method="POST">${number}</Number>`
      : number}</Dial>`,
  );
}

export function buildVoicemailFallbackTwiml(input: {
  afterCallUrl: string;
  businessName?: string | null;
}) {
  const businessName = normalizeVoiceBusinessName(input.businessName);
  const intro = businessName
    ? `Thanks for calling ${businessName}. We're helping another customer right now. Please leave a message after the tone.`
    : "Thanks for calling. We're helping another customer right now. Please leave a message after the tone.";

  return twimlResponse(
    [
      `<Say>${escapeTwiml(intro)}</Say>`,
      `<Record maxLength="90" playBeep="true" action="${escapeTwiml(input.afterCallUrl)}" method="POST" />`,
      "<Say>Thanks. We will get back to you shortly.</Say>",
    ].join(""),
  );
}

export function buildCallbackTextOfferTwiml(input: {
  actionUrl: string;
  disclosure: string;
}) {
  const choiceStart = input.disclosure.indexOf("For a phone callback with no text");
  const disclosure = choiceStart === -1 ? "" : input.disclosure.slice(0, choiceStart).trim();
  const choices = choiceStart === -1 ? input.disclosure : input.disclosure.slice(choiceStart);
  // Twilio can interrupt a Say nested in Gather as soon as it hears a digit.
  // Play the actual SMS disclosures first so callers hear them before opting in.
  return twimlResponse(
    (disclosure ? `<Say>${escapeTwiml(disclosure)}</Say>` : "") +
    `<Gather input="dtmf" numDigits="1" timeout="5" actionOnEmptyResult="true" action="${escapeTwiml(input.actionUrl)}" method="POST"><Say>${escapeTwiml(choices)}</Say></Gather>`,
  );
}

export function buildCallbackTextConfirmationTwiml(confirmation: string) {
  return twimlResponse(`<Say>${escapeTwiml(confirmation)}</Say><Hangup />`);
}


export function buildOfficeScreenTwiml(actionUrl: string) {
  return twimlResponse(`<Gather input="dtmf" numDigits="1" timeout="5" actionOnEmptyResult="true" method="POST" action="${escapeTwiml(actionUrl)}"><Say>Endeavor Homes Northwest call. Press 1 to connect.</Say></Gather><Hangup />`);
}

export function finishOfficeScreenTwiml(accepted: boolean) {
  return twimlResponse(accepted ? "" : "<Hangup />");
}
