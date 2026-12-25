"use client";

import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import type { ViewCommon } from "@/features/engine/contract";
import { remainingMs } from "@/features/ui/clock";
import { Dialog } from "@/features/ui/dialog";
import { Icon } from "@/features/ui/icons";
import { channelFor, cueFor, finalTiming, type Channel } from "./cues";
import { SoundPlayer } from "./player";

type Switch = "off" | "loading" | "on" | "error";
const silent: Record<Channel, Switch> = { music: "off", effects: "off" };

export function SoundControls({
  view,
  fresh,
  stale,
  clockOffsetMs,
}: {
  view: ViewCommon;
  fresh: ViewCommon["lastEvent"];
  stale: boolean;
  clockOffsetMs: number;
}) {
  const player = useRef<SoundPlayer | null>(null);
  const [open, setOpen] = useState(false);
  const [channels, setChannels] = useState(silent);
  const [interrupted, setInterrupted] = useState(false);
  const [volume, setVolume] = useState(75);
  const id = useId();
  const live = !stale && !view.paused && !interrupted;
  const music = live && channels.music === "on";
  const effects = live && channels.effects === "on";
  const enabled = (channels.music === "on" || channels.effects === "on") && volume > 0;
  const audible = enabled && !interrupted;

  useEffect(() => () => player.current?.close(), []);

  useEffect(() => {
    if (!interrupted || !enabled) return;
    function recover() {
      if (!document.hidden) player.current?.resume();
    }
    document.addEventListener("visibilitychange", recover);
    document.addEventListener("click", recover);
    document.addEventListener("keydown", recover);
    return () => {
      document.removeEventListener("visibilitychange", recover);
      document.removeEventListener("click", recover);
      document.removeEventListener("keydown", recover);
    };
  }, [interrupted, enabled]);

  async function toggle(channel: Channel, checked: boolean) {
    setChannels((old) => ({ ...old, [channel]: checked ? "loading" : "off" }));
    if (!checked) {
      player.current?.cancelLoad(channel);
      return;
    }
    let result: Switch;
    try {
      player.current ??= new SoundPlayer(volume, setInterrupted);
      if (!(await player.current.enable(channel))) return;
      result = "on";
    } catch {
      result = "error";
    }
    setChannels((old) => ({ ...old, [channel]: result }));
  }

  function muteAll() {
    void toggle("music", false);
    void toggle("effects", false);
  }

  // The theme follows the scene. The final timer is authoritative even if
  // we joined late, paused or lost the connection while answers were open.
  const theme =
    view.phase === "lobby" ? "lobby" : view.final?.stage === "answering" ? "final" : null;
  const deadline = theme === "final" ? view.timer?.endsAt : null;
  const position = useRef(0);
  const playTheme = useEffectEvent(() => {
    const timed = theme === "final" && view.timer;
    const timing = timed
      ? finalTiming(remainingMs(timed, Date.now(), clockOffsetMs))
      : { offset: position.current };
    player.current?.play("the-floor-is-yours", {
      ...timing,
      level: theme === "lobby" ? 0.46 : 0.3,
    });
  });
  useEffect(() => {
    position.current = 0;
  }, [theme, channels.music]);
  useEffect(() => {
    const audio = player.current;
    if (!music) {
      audio?.stop("music");
      return;
    }
    if (!theme || !audio) return;
    playTheme();
    return () => {
      const stoppedAt = audio.stop("music", "the-floor-is-yours");
      if (stoppedAt !== null) position.current = stoppedAt;
    };
  }, [music, theme, deadline]);

  const opening = view.clue?.stage === "open";
  useEffect(() => {
    if (!effects) player.current?.stop("effects");
    else if (!opening) player.current?.stop("effects", "open");
  }, [effects, opening]);

  // A single public event survives many snapshots. Changing volume, unmuting
  // or receiving a better clock estimate must never replay that event.
  const playCue = useEffectEvent(() => {
    if (!fresh || !live) return;
    const cue = cueFor(fresh.event, view);
    if (!cue) return;
    if (channelFor(cue.clip) === "music") {
      if (music) player.current?.play(cue.clip, { level: 0.75 });
      return;
    }
    if (!effects) return;
    const delay =
      cue.opensAt === undefined
        ? 0
        : Math.max(0, (cue.opensAt - Date.now() - clockOffsetMs) / 1000);
    player.current?.play(cue.clip, { rate: cue.rate, delay });
  });
  useEffect(() => {
    playCue();
  }, [fresh?.revision]);

  function channelSwitch(channel: Channel, label: string, hint: string) {
    const status = channels[channel];
    const hintId = `${id}-${channel}`;
    return (
      <div className="sound-channel">
        <label className="check">
          {label}
          <input
            type="checkbox"
            aria-describedby={hintId}
            checked={status === "on" || status === "loading"}
            onChange={(event) => void toggle(channel, event.target.checked)}
          />
        </label>
        <p className="muted" role="status" id={hintId}>
          {status === "loading"
            ? "Loading…"
            : status === "error"
              ? "Couldn’t play sound. Switch it on to try again."
              : hint}
        </p>
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        className="btn btn--small sound-button"
        aria-haspopup="dialog"
        aria-label={!enabled ? "Sound, off" : interrupted ? "Sound, interrupted" : "Sound, on"}
        onClick={() => setOpen(true)}
      >
        <Icon name={audible ? "speaker" : "muted"} />
        <span>Sound</span>
      </button>
      <Dialog
        open={open}
        title="Sound on this screen"
        description={
          enabled && interrupted
            ? "Your browser paused audio. Tap or press a key to resume."
            : "For clear sound, use just one set of speakers."
        }
        className="sound-dialog"
        onClose={() => setOpen(false)}
        footer={
          <>
            {view.phase === "lobby" ? (
              <button
                type="button"
                className="btn btn--quiet"
                disabled={!effects || volume === 0}
                onClick={() => player.current?.play("buzz")}
              >
                Test buzzer
              </button>
            ) : null}
            <button type="button" className="btn" onClick={muteAll}>
              Mute all
            </button>
            <button type="button" className="btn btn--primary" onClick={() => setOpen(false)}>
              Done
            </button>
          </>
        }
      >
        {channelSwitch(
          "effects",
          "Sound effects",
          "Hear players join, buzz in and score. A bell marks time’s up.",
        )}
        {channelSwitch(
          "music",
          "Music",
          "“The Floor Is Yours” plays in the lobby and final round, with short fanfares for new rounds and results.",
        )}
        <label className="sound-volume">
          Volume
          <input
            type="range"
            min="0"
            max="100"
            value={volume}
            aria-valuetext={`${volume}%`}
            onChange={(event) => {
              const value = event.target.valueAsNumber;
              setVolume(value);
              player.current?.setVolume(value);
            }}
          />
          <span className="num" aria-hidden="true">
            {volume}%
          </span>
        </label>
      </Dialog>
    </>
  );
}
