"use client";

import { useState } from "react";
import { connections, curve, DESK, EDGES, LOBES, NODES, type MapNode } from "@/lib/agent-map";
import { TEAM } from "@/lib/agent-team-data";

export type Live = Record<string, { text: string; ago: string | null; fresh: boolean; state?: "ok" | "idle" | "broke" | "waiting" }>;

const STATE_COLOR = { ok: "#18a957", idle: "#e0a100", broke: "#e5484d", waiting: "#a6a3b8" };

const OUTSIDE: Record<string, string> = {
  Tom: "You. The agents ask you only what needs you, and learn from every answer. Your decisions start the next step.",
  Gmail: "Your inbox. A copier in your Gmail sends broker emails to the desk every few minutes.",
  Drive: "Each deal's folder in Acquisitions. The documents live here, and the reader reads them from here.",
  Sites: "The listing sites (Bsale, business2sell and the rest), where enquiries are sent.",
  [DESK]: "The brain's memory: the database every agent reads and writes. No agent calls another. Each one writes what it did here (a task, a read request, a draft, a note) and the next agent picks it up on its run.",
};

const byId = new Map(NODES.map((n) => [n.id, n]));

/** A point on the hand-off's curve, halfway: where its words go. */
function middle(a: MapNode, b: MapNode): { x: number; y: number } {
  const [, sx, sy, cx, cy, ex, ey] = /M([\d.-]+),([\d.-]+) Q([\d.-]+),([\d.-]+) ([\d.-]+),([\d.-]+)/.exec(curve(a, b))!.map(Number);
  return { x: 0.25 * sx + 0.5 * cx + 0.25 * ex, y: 0.25 * sy + 0.5 * cy + 0.25 * ey };
}

/**
 * The agent team as one brain (Chen's ask, 16 Dec): the desk is its memory in the middle, Maia its manager on top, and
 * the agents sit in three lobes. Tap one to light up who it hears from and whom it hands work to.
 */
export function BrainMap({ live }: { live: Live }) {
  const [picked, setPicked] = useState<string | null>(null);
  const node = picked ? byId.get(picked) ?? null : null;
  const agent = picked ? TEAM.find((a) => a.name === picked) : undefined;
  const links = picked ? connections(picked) : null;
  const touches = (from: string, to: string) => !picked || from === picked || to === picked || picked === DESK;

  return (
    <div className="brainmap">
      <svg viewBox="0 0 1000 670" role="img" aria-label="The agent team as a brain: who hands what to whom" onClick={() => setPicked(null)}>
        <defs>
          {(["senses", "thinking", "action", "manager", "memory"] as const).map((l) => (
            <radialGradient key={l} id={`glow-${l}`}>
              <stop offset="0%" stopColor={LOBES[l].color} stopOpacity="0.22" />
              <stop offset="100%" stopColor={LOBES[l].color} stopOpacity="0" />
            </radialGradient>
          ))}
          <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="currentColor" />
          </marker>
        </defs>

        {/* The brain: two hemispheres and a few folds, faint, behind everything. */}
        <g className="bm-brain" aria-hidden="true">
          <path d="M500,28 C390,6 250,30 190,110 C120,130 95,230 125,300 C85,370 120,470 200,500 C220,575 330,600 430,585 C460,600 490,600 500,590
                   C510,600 540,600 570,585 C670,600 780,575 800,500 C880,470 915,370 875,300 C905,230 880,130 810,110 C750,30 610,6 500,28 Z" />
          <path d="M500,40 C480,160 520,300 500,580" className="bm-fold" />
          <path d="M200,200 C260,180 300,230 360,210" className="bm-fold" />
          <path d="M160,400 C230,380 260,430 330,410" className="bm-fold" />
          <path d="M640,210 C700,190 740,240 820,220" className="bm-fold" />
          <path d="M660,420 C720,400 770,450 840,420" className="bm-fold" />
        </g>
        <circle cx="290" cy="300" r="210" fill="url(#glow-senses)" />
        <circle cx="770" cy="300" r="230" fill="url(#glow-thinking)" />
        <circle cx="420" cy="520" r="200" fill="url(#glow-action)" />
        <circle cx="500" cy="70" r="120" fill="url(#glow-manager)" />
        <circle cx="500" cy="320" r="150" fill="url(#glow-memory)" />

        {/* Every hand-off goes through the desk. */}
        <circle cx="500" cy="320" r="56" className="bm-desk" />
        <circle cx="500" cy="320" r="70" className="bm-desk-ring" />

        {EDGES.map((e, i) => {
          const a = byId.get(e.from)!, b = byId.get(e.to)!;
          const on = touches(e.from, e.to);
          const lit = picked && (e.from === picked || e.to === picked);
          return (
            <path key={i} d={curve(a, b)} markerEnd="url(#arrow)"
              className={`bm-edge${e.route && !picked ? " route" : ""}${lit ? " lit" : ""}${on ? "" : " dim"}`}
              style={{ color: lit ? LOBES[(e.from === picked ? a : b).lobe === "outside" ? "manager" : (e.from === picked ? a : b).lobe].color : undefined }} />
          );
        })}

        {picked && picked !== DESK ? EDGES.filter((e) => e.from === picked || e.to === picked).map((e, i) => {
          const p = middle(byId.get(e.from)!, byId.get(e.to)!);
          return <text key={`t${i}`} x={p.x} y={p.y} className="bm-edge-label" textAnchor="middle">{e.what}</text>;
        }) : null}

        {NODES.map((n) => {
          const color = LOBES[n.lobe].color;
          const dimmed = picked && picked !== n.id && picked !== DESK && !EDGES.some((e) => (e.from === picked && e.to === n.id) || (e.to === picked && e.from === n.id));
          const big = n.id === DESK ? 48 : n.lobe === "manager" ? 34 : n.lobe === "outside" ? 28 : 26;
          const state = live[n.id];
          return (
            <g key={n.id} className={`bm-node ${n.lobe}${picked === n.id ? " picked" : ""}${dimmed ? " dim" : ""}`} tabIndex={0} role="button"
              aria-label={`${n.label}: show who it talks to`} transform={`translate(${n.x},${n.y})`}
              onClick={(ev) => { ev.stopPropagation(); setPicked(picked === n.id ? null : n.id); }}
              onKeyDown={(ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); setPicked(picked === n.id ? null : n.id); } }}>
              {state?.fresh ? <circle r={big + 7} className="bm-pulse" style={{ stroke: color }} /> : null}
              <circle r={big} className="bm-dot" style={{ stroke: color }} />
              <text className="bm-icon" textAnchor="middle" dy="0.35em" fontSize={n.id === DESK ? 40 : 24}>{n.icon}</text>
              {state?.state ? <circle cx={big * 0.72} cy={-big * 0.72} r={7} className="bm-state" style={{ fill: STATE_COLOR[state.state] }}>
                <title>{state.state === "ok" ? "Working" : state.state === "idle" ? "Quiet too long" : state.state === "broke" ? "Broke on its last run" : "Waiting for work"}</title></circle> : null}
              <text className="bm-label" textAnchor="middle" y={big + 17}>{n.id === DESK ? "The desk · memory" : n.label}</text>
            </g>
          );
        })}
      </svg>

      <div className="bm-legend" aria-hidden="true">
        {(["manager", "senses", "thinking", "action", "memory"] as const).map((l) => (
          <span key={l}><i style={{ background: LOBES[l].color }} /> <b>{LOBES[l].name}</b> {LOBES[l].about}</span>
        ))}
        <span><i className="bm-legend-pulse" /> worked in the last hour</span>
        <span><i style={{ background: STATE_COLOR.ok }} /> working <i style={{ background: STATE_COLOR.idle }} /> quiet too long <i style={{ background: STATE_COLOR.broke }} /> broke</span>
      </div>

      <div className="bm-panel" aria-live="polite">
        {!node ? (
          <p className="lsub">Tap any part of the brain to see what it does, who hands it work and whom it hands work to. The moving line is a deal&apos;s main path: from a broker&apos;s email to your yes.</p>
        ) : (
          <>
            <div className="bm-panel-top">
              <span className="bm-panel-icon" aria-hidden="true">{node.icon}</span>
              <b>{node.id === DESK ? "The desk (the brain's memory)" : node.label}</b>
              <span className="bm-lobe" style={{ background: LOBES[node.lobe].color }}>{LOBES[node.lobe].name}</span>
              {agent ? <span className="lsub">🕒 {agent.when}</span> : null}
            </div>
            <p>{agent?.job ?? OUTSIDE[node.id]}</p>
            {live[node.id] ? <p className="team-did"><b>Last:</b> {live[node.id].text || "nothing to do"} {live[node.id].ago ? <span>· {live[node.id].ago}</span> : null}</p> : null}
            {links && node.id !== DESK ? (
              <div className="bm-flows">
                <div><h3>Hears from</h3>{links.from.length ? <ul>{links.from.map((e, i) => <li key={i}><button type="button" className="plain dark" onClick={() => setPicked(e.from)}>{byId.get(e.from)!.icon} {byId.get(e.from)!.label}</button>: {e.what}</li>)}</ul> : <p className="lsub">Starts by itself, on its schedule.</p>}</div>
                <div><h3>Hands to</h3>{links.to.length ? <ul>{links.to.map((e, i) => <li key={i}><button type="button" className="plain dark" onClick={() => setPicked(e.to)}>{byId.get(e.to)!.icon} {byId.get(e.to)!.label}</button>: {e.what}</li>)}</ul> : <p className="lsub">Nothing: it ends here.</p>}</div>
              </div>
            ) : null}
            {node.id === "Maia" ? <a className="btn primary" href="/#tell" style={{ justifySelf: "start" }}>Ask Maia on Today</a> : null}
            {agent ? <dl><dt>Reads</dt><dd>{agent.reads}</dd><dt>Asks you</dt><dd>{agent.asks}</dd></dl> : null}
          </>
        )}
      </div>
    </div>
  );
}
