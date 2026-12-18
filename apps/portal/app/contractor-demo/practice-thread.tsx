"use client";

import { useState } from "react";
import s from "./demo.module.css";

const times = ["Tuesday at 10 AM", "Thursday at 2 PM"];
const choices = [
  {
    service: "Paver patio",
    request:
      "We want a 12 by 16 paver patio in Tacoma. Could someone come take a look next week?",
    qty: 192,
    unit: "sq ft",
    price: 22,
  },
  {
    service: "Fence replacement",
    request:
      "Our back fence is down in Tacoma. Can you quote 60 feet of cedar fencing next week?",
    qty: 60,
    unit: "linear ft",
    price: 48,
  },
  {
    service: "Junk removal",
    request:
      "We have a garage full of old furniture in Tacoma. Can you stop by next week and give us a price?",
    qty: 2,
    unit: "loads",
    price: 325,
  },
];
const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

export default function PracticeThread() {
  const [index, setIndex] = useState(0);
  const [run, setRun] = useState(0);
  return (
    <>
      <div className={s.heading}>
        <h1>From missed call to estimate</h1>
        <button type="button" onClick={() => setRun(run + 1)}>
          ↻ Restart
        </button>
      </div>
      <div className={s.trades} role="group" aria-label="Sample job">
        {choices.map(({ service }, i) => (
          <button
            key={service}
            type="button"
            aria-pressed={index === i}
            onClick={() => setIndex(i)}
          >
            {service}
          </button>
        ))}
      </div>
      <Scenario key={index + "-" + run} job={choices[index]!} />
    </>
  );
}

// Local state only. There is deliberately no send, CRM or calendar API in this component.
function Scenario({ job }: { job: (typeof choices)[number] }) {
  const [stage, setStage] = useState<"reply" | "visit" | "pricing" | "review">(
    "reply",
  );
  const [time, setTime] = useState(times[0]!);
  const [intro, setIntro] = useState("Hi Sam, we can come take a look.");
  const [qty, setQty] = useState(String(job.qty));
  const [price, setPrice] = useState(String(job.price));
  const valid =
    /^\d{1,5}$/.test(qty) &&
    Number(qty) > 0 &&
    /^\d{1,5}(\.\d{1,2})?$/.test(price) &&
    Number(price) > 0;
  const total = (Number(qty) * Math.round(Number(price) * 100)) / 100;
  const booked = stage === "pricing" || stage === "review";
  return (
    <section className={s.grid}>
      <article className={s.thread}>
        <div className={s.contact}>
          <span className={s.avatar}>SR</span>
          <div>
            <h2>Sam Rivera</h2>
            <small>Tacoma, WA · Sample customer</small>
          </div>
        </div>
        <div className={s.chat} aria-live="polite">
          <span className={s.call}>Missed call · 9:12 AM</span>
          <div className={s.out}>
            <small>Automatic text</small>Sorry we missed your call! What kind of
            work do you need help with?
          </div>
          <div className={s.received}>{job.request}</div>
          {stage !== "reply" && (
            <>
              <div className={s.out}>
                {intro.trim()} Does {time} work?
              </div>
              <div className={s.received}>Yes, that works. See you then!</div>
            </>
          )}
        </div>
      </article>
      <article className={s.panel}>
        <div className={s.steps} aria-live="polite">
          {["Reply", "Schedule", "Estimate"].map((name, i) => (
            <span
              key={name}
              data-active={i <= (booked ? 2 : stage === "visit" ? 1 : 0)}
            >
              {name}
            </span>
          ))}
        </div>
        {stage === "reply" ? (
          <>
            <h2>Offer a walkthrough</h2>
            <label>
              Your reply
              <textarea
                value={intro}
                maxLength={320}
                onChange={(e) => setIntro(e.target.value)}
                rows={2}
              />
            </label>
            <label>
              Proposed time
              <select value={time} onChange={(e) => setTime(e.target.value)}>
                {times.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            <p>Does {time} work?</p>
            <button
              className={s.primary}
              disabled={!intro.trim()}
              onClick={() => setStage("visit")}
            >
              Simulate reply →
            </button>
          </>
        ) : stage === "visit" ? (
          <>
            <h2>Sam confirmed</h2>
            <strong>{time}</strong>
            <p>{job.service} walkthrough · Tacoma</p>
            <button className={s.primary} onClick={() => setStage("pricing")}>
              Book sample visit →
            </button>
          </>
        ) : (
          <>
            <small>Visit booked · {time}</small>
            <h2>{stage === "review" ? "Estimate preview" : "Price the job"}</h2>
            <strong>{job.service}</strong>
            {stage === "pricing" ? (
              <div className={s.fields}>
                <label>
                  Qty ({job.unit})
                  <input
                    inputMode="numeric"
                    maxLength={5}
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                  />
                </label>
                <label>
                  Unit price ($)
                  <input
                    inputMode="decimal"
                    maxLength={8}
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                  />
                </label>
              </div>
            ) : (
              <p>
                Sam Rivera · Tacoma
                <br />
                {qty} {job.unit} × {money.format(Number(price))}
              </p>
            )}
            <div className={s.total} aria-live="polite">
              Sample subtotal
              <strong>{valid ? money.format(total) : "—"}</strong>
            </div>
            {!valid && (
              <p role="alert">
                Use a positive whole quantity and a price with up to two decimal
                places.
              </p>
            )}
            <button
              className={s.primary}
              disabled={!valid}
              onClick={() =>
                setStage(stage === "review" ? "pricing" : "review")
              }
            >
              {stage === "review" ? "Edit pricing" : "Preview estimate →"}
            </button>
          </>
        )}
      </article>
    </section>
  );
}
