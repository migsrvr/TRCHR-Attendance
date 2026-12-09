"use client";

import { useSyncExternalStore } from "react";

import { detectInAppBrowser, detectPlatform, type MobilePlatform } from "@/lib/device/platform";

export interface DeviceInfo {
  platform: MobilePlatform;
  inApp: string | null;
}

const SERVER_DEVICE: DeviceInfo = { platform: "other", inApp: null };

let cachedKey: string | null = null;
let cachedDevice: DeviceInfo = SERVER_DEVICE;

function subscribe(): () => void {
  return () => {};
}

function getServerSnapshot(): DeviceInfo {
  return SERVER_DEVICE;
}

/** The browser's value, cached so React gets the same object until the browser changes. */
export function readClientDevice(): DeviceInfo {
  const ua = navigator.userAgent;
  const touchPoints = navigator.maxTouchPoints;
  const key = `${ua}|${touchPoints}`;
  if (key !== cachedKey) {
    cachedKey = key;
    cachedDevice = {
      platform: detectPlatform(ua, touchPoints),
      inApp: detectInAppBrowser(ua),
    };
  }
  return cachedDevice;
}

/**
 * The intern's phone platform and in-app browser. Starts as "other" on the
 * server (the server can't know), so SSR renders both iPhone and Android help.
 */
export function useDevice(): DeviceInfo {
  return useSyncExternalStore(subscribe, readClientDevice, getServerSnapshot);
}
