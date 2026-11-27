"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { Mic, MicOff, PhoneOff, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { track } from "@/lib/analytics";
import "./StaticRuhanaWidget.css";

const VIDEO_ELEMENT_ID = "rhn-live-video";
const CONNECT_TIMEOUT_MS = 45000;
// Matches the phone layout in StaticRuhanaWidget.css.
const PHONE_QUERY = "(max-width: 520px), (max-height: 520px) and (pointer: coarse)";

const loadAnamSdk = () => import("@anam-ai/js-sdk");

// Anam signs the idle clip URL for one hour, so it is fetched at runtime.
// The response is shared through the CDN; `fresh` skips that copy.
const fetchPreviewVideoUrl = async (fresh = false) => {
  const response = await fetch(
    fresh ? `/api/isla/preview?fresh=${Date.now()}` : "/api/isla/preview",
  );
  if (!response.ok) return null;
  const { videoUrl } = await response.json();
  return videoUrl || null;
};

// Isla's tools (defined in src/lib/isla/persona.js) run here, against the BOS
// API, and their results go back to her.
const islaApi = async (url) => {
  try {
    const response = await fetch(url);
    const data = await response.json();
    return data.text || "That information is not available right now.";
  } catch {
    return "The BOS directory could not be reached just now.";
  }
};

function registerIslaTools(client, router) {
  client.registerToolCallHandler("find_surgeons", {
    onStart: async ({ arguments: args = {} }) => {
      track("isla_tool_call", { label: "find_surgeons" });
      const query = new URLSearchParams({
        need: args.need || "",
        location: args.location || "",
        name: args.name || "",
      });
      return islaApi(`/api/isla/surgeons?${query}`);
    },
  });
  client.registerToolCallHandler("get_surgeon_details", {
    onStart: async ({ arguments: args = {} }) => {
      track("isla_tool_call", { label: "get_surgeon_details" });
      return islaApi(`/api/isla/surgeons/${encodeURIComponent(args.slug || "")}`);
    },
  });
  client.registerToolCallHandler("read_site_page", {
    onStart: async ({ arguments: args = {} }) => {
      track("isla_tool_call", { label: "read_site_page" });
      return islaApi(`/api/isla/page?${new URLSearchParams({ path: args.path || "" })}`);
    },
  });
  client.registerToolCallHandler("open_page", {
    onStart: async ({ arguments: args = {} }) => {
      track("isla_tool_call", { label: "open_page" });
      const path = String(args.path || "").trim();
      if (!/^\/[a-z0-9\-/]*$/i.test(path) || path.startsWith("//")) {
        return "That is not a BOS page that can be opened.";
      }
      // Client side navigation, so the call carries on.
      router.push(path);
      return "The page is now open on screen.";
    },
  });
  client.registerToolCallHandler("open_booking_page", {
    onStart: async ({ arguments: args = {} }) => {
      track("isla_tool_call", { label: "open_booking_page" });
      try {
        const response = await fetch(`/api/isla/booking?${new URLSearchParams({ slug: args.slug || "" })}`);
        const { path, text } = await response.json();
        if (path?.startsWith("/book-appointment?")) router.push(path);
        return text || "The booking page could not be opened just now.";
      } catch {
        return "The booking page could not be opened just now. Suggest the Book Appointment button on the surgeon's profile.";
      }
    },
  });
}

export default function StaticRuhanaWidget({
  agentName,
  imageUrl,
  position = "right",
}) {
  const [open, setOpen] = useState(false);
  // idle | connecting | live
  const [callState, setCallState] = useState("idle");
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [callError, setCallError] = useState("");
  const router = useRouter();
  const clientRef = useRef(null);
  const attemptRef = useRef(0);
  const timeoutRef = useRef(null);
  const videoRef = useRef(null);
  const previewVideoRef = useRef(null);
  const previewSlotRef = useRef(null);
  const audioContextRef = useRef(null);
  const stopVoiceMeterRef = useRef(null);

  // On phones the round avatar grows and shrinks with Isla's voice. Her audio
  // level is read locally and handed to CSS as --rhn-voice (0 to 1).
  const startVoiceMeter = useCallback((stream) => {
    const context = audioContextRef.current;
    const avatar = videoRef.current?.parentElement;
    if (!context || !avatar || !stream?.getAudioTracks?.().length) return;
    if (!window.matchMedia(PHONE_QUERY).matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    stopVoiceMeterRef.current?.();
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);

    const samples = new Uint8Array(analyser.fftSize);
    let level = 0;
    let frame = requestAnimationFrame(function measure() {
      analyser.getByteTimeDomainData(samples);
      let sum = 0;
      for (const sample of samples) sum += ((sample - 128) / 128) ** 2;
      const loudness = Math.min(1, Math.sqrt(sum / samples.length) * 5);
      level = level * 0.65 + loudness * 0.35;
      avatar.style.setProperty("--rhn-voice", level.toFixed(3));
      frame = requestAnimationFrame(measure);
    });

    stopVoiceMeterRef.current = () => {
      cancelAnimationFrame(frame);
      source.disconnect();
      avatar.style.removeProperty("--rhn-voice");
    };
  }, []);

  // One looping idle clip is shared by the launcher and the open panel. It is
  // created outside React and moved between the two avatar slots, so it keeps
  // playing from the same frame when the widget opens or closes.
  const attachPreview = useCallback((slot) => {
    previewSlotRef.current = slot;
    const video = previewVideoRef.current;
    if (!slot || !video) return;

    slot.appendChild(video);
    video.play().catch(() => {});
  }, []);

  useEffect(() => {
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (reducedMotion || navigator.connection?.saveData) return undefined;

    let cancelled = false;
    let refreshing = false;

    const video = document.createElement("video");
    video.className = "rhn-preview-video";
    video.muted = true;
    video.loop = true;
    video.autoplay = true;
    video.playsInline = true;
    video.setAttribute("aria-hidden", "true");
    video.addEventListener("playing", () => {
      video.classList.add("rhn-video-on");
    });
    // A long visit can outlive the signed URL; swap in a fresh one.
    video.addEventListener("error", async () => {
      if (refreshing || cancelled) return;
      refreshing = true;
      const resumeAt = video.currentTime;
      const url = await fetchPreviewVideoUrl(true).catch(() => null);
      if (cancelled || !url) return;
      video.src = url;
      video.currentTime = resumeAt;
      video.play().catch(() => {});
      setTimeout(() => {
        refreshing = false;
      }, 60000);
    });

    const start = async () => {
      const url = await fetchPreviewVideoUrl().catch(() => null);
      if (cancelled || !url) return;

      video.src = url;
      previewVideoRef.current = video;
      if (previewSlotRef.current) attachPreview(previewSlotRef.current);
    };

    // Wait for the page to finish loading so the clip never competes with it.
    if (document.readyState === "complete") {
      start();
    } else {
      window.addEventListener("load", start, { once: true });
    }

    return () => {
      cancelled = true;
      window.removeEventListener("load", start);
      previewVideoRef.current = null;
      video.removeAttribute("src");
      video.load();
      video.remove();
    };
  }, [attachPreview]);

  // Fetch the SDK as soon as the panel opens so Call now starts faster.
  useEffect(() => {
    if (open) loadAnamSdk().catch(() => {});
  }, [open]);

  const endCall = useCallback((message = "") => {
    attemptRef.current += 1;
    clearTimeout(timeoutRef.current);

    const client = clientRef.current;
    clientRef.current = null;
    client?.stopStreaming().catch(() => {});

    stopVoiceMeterRef.current?.();
    stopVoiceMeterRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;

    setCallState("idle");
    setVideoPlaying(false);
    setMuted(false);
    setCallError(message);
  }, []);

  useEffect(
    () => () => {
      clearTimeout(timeoutRef.current);
      clientRef.current?.stopStreaming().catch(() => {});
      stopVoiceMeterRef.current?.();
      audioContextRef.current?.close().catch(() => {});
    },
    [],
  );

  const startCall = async () => {
    if (callState !== "idle") return;

    const attempt = ++attemptRef.current;
    const isCurrent = () => attempt === attemptRef.current;
    let live = false;

    setCallState("connecting");
    setCallError("");
    track("isla_call_click");

    // Created inside the tap, so phones allow it to run.
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass && !audioContextRef.current) {
        audioContextRef.current = new AudioContextClass();
      }
      audioContextRef.current?.resume().catch(() => {});
    } catch {
      audioContextRef.current = null;
    }

    timeoutRef.current = setTimeout(() => {
      if (isCurrent() && !live) {
        endCall("Taking too long to connect. Please try again.");
      }
    }, CONNECT_TIMEOUT_MS);

    try {
      const [{ createClient, AnamEvent }, response] = await Promise.all([
        loadAnamSdk(),
        fetch("/api/isla/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ path: window.location.pathname }),
        }),
      ]);

      if (response.status === 429) {
        if (isCurrent()) {
          endCall("Too many calls just now. Please try again in a few minutes.");
        }
        return;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const { sessionToken } = await response.json();
      if (!isCurrent()) return;

      const client = createClient(sessionToken, {
        metrics: { disableClientMetrics: true },
      });
      clientRef.current = client;
      registerIslaTools(client, router);

      // stopStreaming does nothing while the session is still starting, so a
      // call closed mid connect is hung up as soon as it comes up.
      const hangUpIfStale = () => {
        if (isCurrent()) return false;
        client.stopStreaming().catch(() => {});
        return true;
      };

      client.addListener(AnamEvent.SESSION_READY, hangUpIfStale);

      client.addListener(AnamEvent.VIDEO_PLAY_STARTED, () => {
        if (hangUpIfStale()) return;
        live = true;
        track("isla_call_connected");
        clearTimeout(timeoutRef.current);
        setVideoPlaying(true);
        setCallState("live");
      });

      client.addListener(AnamEvent.AUDIO_STREAM_STARTED, (stream) => {
        if (!isCurrent()) return;
        try {
          startVoiceMeter(stream);
        } catch {
          // The avatar simply stays still if the browser cannot read the level.
        }
      });

      client.addListener(AnamEvent.MIC_PERMISSION_DENIED, () => {
        if (isCurrent()) {
          endCall(`Allow microphone access to talk with ${agentName}.`);
        }
      });

      client.addListener(AnamEvent.CONNECTION_CLOSED, () => {
        if (!isCurrent()) return;
        endCall(
          live ? "" : `${agentName} could not connect. Please try again.`,
        );
      });

      await client.streamToVideoElement(VIDEO_ELEMENT_ID);
      hangUpIfStale();
    } catch {
      if (isCurrent()) {
        endCall(`${agentName} is unavailable right now. Please try again.`);
      }
    }
  };

  const toggleMute = () => {
    const client = clientRef.current;
    if (!client) return;

    const state = muted ? client.unmuteInputAudio() : client.muteInputAudio();
    setMuted(state.isMuted);
  };

  const closeWidget = () => {
    endCall();
    setOpen(false);
  };

  const avatar = (round = false) => (
    <span
      className={
        round
          ? `rhn-round-avatar rhn-round-avatar-${callState}`
          : "rhn-avatar"
      }
    >
      <Image
        src={imageUrl}
        alt=""
        fill
        priority
        sizes={round ? "176px" : "84px"}
        style={{
          objectFit: "cover",
          objectPosition: round ? "center 18%" : "center 22%",
          zIndex: 1,
        }}
        onError={(event) => {
          event.currentTarget.style.display = "none";
        }}
      />
      <span className="rhn-preview-slot" ref={attachPreview} />
      {round && (
        <video
          ref={videoRef}
          id={VIDEO_ELEMENT_ID}
          className={`rhn-video ${videoPlaying ? "rhn-video-on" : ""}`}
          autoPlay
          playsInline
        />
      )}
      <i aria-hidden="true" />
    </span>
  );

  const statusText = {
    idle: "Ask naturally. Your patient navigator can help you explore BOS.",
    connecting: `Connecting to ${agentName}. Allow microphone access if asked.`,
    live: `${agentName} is listening. Speak naturally.`,
  }[callState];

  return (
    <aside
      className={`rhn-static-widget rhn-${position}`}
      aria-label={`${agentName} patient navigator`}
    >
      {open ? (
        <section className={`rhn-preview-panel rhn-panel-${callState}`}>
          <button
            className="rhn-close"
            type="button"
            aria-label={`Close ${agentName}`}
            title="Close"
            onClick={closeWidget}
          >
            <X aria-hidden="true" />
          </button>

          {avatar(true)}

          <strong>Talk with {agentName}</strong>

          <p aria-live="polite">{statusText}</p>

          {callState === "live" ? (
            <div className="rhn-call-controls">
              <button
                className={`rhn-mute ${muted ? "rhn-mute-on" : ""}`}
                type="button"
                aria-label={muted ? "Unmute microphone" : "Mute microphone"}
                aria-pressed={muted}
                title={muted ? "Unmute" : "Mute"}
                onClick={toggleMute}
              >
                {muted ? <MicOff aria-hidden="true" /> : <Mic aria-hidden="true" />}
              </button>

              <button
                className="rhn-call rhn-end-call"
                type="button"
                onClick={() => endCall()}
              >
                <PhoneOff aria-hidden="true" />
                End call
              </button>
            </div>
          ) : (
            <button
              className="rhn-call"
              type="button"
              disabled={callState === "connecting"}
              onClick={startCall}
            >
              <Mic aria-hidden="true" />
              {callState === "connecting" ? "Connecting..." : "Call now"}
            </button>
          )}

          <small
            className={callError ? "rhn-note rhn-note-error" : "rhn-note"}
            role={callError ? "alert" : undefined}
          >
            {callError || "AI patient navigator. General guidance only."}
          </small>
        </section>
      ) : (
        <div className="rhn-launcher">
          <button
            className="rhn-main"
            type="button"
            aria-expanded="false"
            onClick={() => setOpen(true)}
          >
            <span className="rhn-bubble" aria-hidden="true">
              Need help?
            </span>

            {avatar()}

            <span className="rhn-copy">
              <strong>Need a hand?</strong>
              <small>Talk with {agentName} about this page</small>
            </span>
          </button>

          <button
            className="rhn-mic"
            type="button"
            aria-label={`Open ${agentName}`}
            title={`Open ${agentName}`}
            onClick={() => setOpen(true)}
          >
            <Mic aria-hidden="true" />
          </button>
        </div>
      )}
    </aside>
  );
}
