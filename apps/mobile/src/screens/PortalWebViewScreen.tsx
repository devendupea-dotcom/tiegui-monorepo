import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, ActivityIndicator, Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme, type Theme } from "@react-navigation/native";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView, type WebViewNavigation, type WebViewProps } from "react-native-webview";
import { openMapLink, resolveMapLink } from "../map-link";
import { isPortalUrl, portalBaseUrl, portalPageUrl } from "../portal-url";
import * as ImagePicker from "expo-image-picker";

export type PortalWebViewRouteParams = {
  path: string;
  title: string;
};

const portalOrigin = portalBaseUrl(process.env.EXPO_PUBLIC_PORTAL_BASE_URL, __DEV__);
const BRIDGE_SOURCE = "tiegui-native-photo-bridge";
const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;

const ALLOWED_CONTENT_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);

type ScreenProps = {
  route: {
    params?: PortalWebViewRouteParams;
  };
};

type NativeBridgeAction = "signUpload" | "attachPhoto";

type PendingBridgeRequest = {
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
  timeoutId: ReturnType<typeof setTimeout>;
};

function isNativeIntentUrl(url: string): boolean {
  return /^(tel:|sms:|mailto:)/i.test(url);
}

function isTieGuiUrl(url: string): boolean {
  return isPortalUrl(url, portalOrigin);
}

async function openExternal(url: string): Promise<void> {
  try {
    await Linking.openURL(url);
  } catch {
    console.warn("Unable to open external link.");
  }
}

function buildPortalUrl(path: string): string {
  return portalPageUrl(path, portalOrigin);
}

function parseJobIdFromPortalUrl(url: string): string | null {
  if (!isTieGuiUrl(url)) return null;
  try {
    const parsed = new URL(url);
    const segments = parsed.pathname.split("/").filter(Boolean).map((segment) => decodeURIComponent(segment));
    const [area, resource, id] = segments;

    if (area !== "app" || !id) {
      return null;
    }

    if (resource === "leads") {
      return id;
    }

    if (resource === "jobs" && id !== "records") {
      return id;
    }

    return null;
  } catch {
    return null;
  }
}

function guessContentType(fileName: string | null | undefined): string | null {
  const lower = (fileName || "").toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".heic")) return "image/heic";
  if (lower.endsWith(".heif")) return "image/heif";
  return null;
}

function buildBridgeScript(action: NativeBridgeAction, payload: Record<string, unknown>, requestId: string): string {
  const actionJson = JSON.stringify(action);
  const payloadJson = JSON.stringify(payload);
  const requestIdJson = JSON.stringify(requestId);

  return `
    (function () {
      if (window.location.origin !== ${JSON.stringify(portalOrigin)}) return;
      const action = ${actionJson};
      const payload = ${payloadJson};
      const requestId = ${requestIdJson};
      const source = "${BRIDGE_SOURCE}";

      const post = (data) => {
        if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ source, requestId, action, ...data }));
        }
      };

      const parseResponse = async (response) => {
        const text = await response.text();
        try {
          return JSON.parse(text);
        } catch {
          return text;
        }
      };

      const run = async () => {
        try {
          let response;
          if (action === "signUpload") {
            response = await fetch("/api/photos/sign-upload", {
              method: "POST",
              headers: { "content-type": "application/json" },
              credentials: "include",
              body: JSON.stringify(payload),
            });
          } else if (action === "attachPhoto") {
            response = await fetch("/api/jobs/" + encodeURIComponent(String(payload.jobId || "")) + "/photos", {
              method: "POST",
              headers: { "content-type": "application/json" },
              credentials: "include",
              body: JSON.stringify({ photoId: payload.photoId, caption: payload.caption || "" }),
            });
          } else {
            throw new Error("Unknown bridge action");
          }

          const data = await parseResponse(response);
          const failed = !response.ok || (data && typeof data === "object" && data.ok === false);
          if (failed) {
            const error = data && typeof data === "object" && data.error ? String(data.error) : "Request failed.";
            throw new Error(error);
          }

          post({ ok: true, payload: data });
        } catch (error) {
          post({
            ok: false,
            error: error && typeof error === "object" && "message" in error ? String(error.message) : String(error),
          });
        }
      };

      run();
    })();
    true;
  `;
}

export default function PortalWebViewScreen({ route }: ScreenProps) {
  const params = route.params;
  const path = params?.path || "/app/today?mobile=1";
  const url = buildPortalUrl(path);
  return <PortalPage key={url} url={url} />;
}

function PortalPage({ url }: { url: string }) {
  const theme = useTheme();
  const onAccent = theme.dark ? "#10231d" : "#ffffff";
  const styles = useMemo(() => makeStyles(theme, onAccent), [theme, onAccent]);
  const webViewRef = useRef<WebView<WebViewProps>>(null);
  const pendingBridgeRequestsRef = useRef<Map<string, PendingBridgeRequest>>(new Map());
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [currentUrl, setCurrentUrl] = useState(url);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);

  const activeJobId = useMemo(() => parseJobIdFromPortalUrl(currentUrl), [currentUrl]);

  useEffect(() => {
    if (!uploadNotice) {
      return;
    }
    const timeoutId = setTimeout(() => {
      setUploadNotice(null);
    }, 2600);
    return () => clearTimeout(timeoutId);
  }, [uploadNotice]);

  useEffect(
    () => () => {
      for (const pending of pendingBridgeRequestsRef.current.values()) {
        clearTimeout(pending.timeoutId);
        pending.reject(new Error("Bridge request canceled."));
      }
      pendingBridgeRequestsRef.current.clear();
    },
    [],
  );

  const handleExternalNavigation = useCallback((targetUrl: string): boolean => {
    if (!targetUrl) return false;
    if (!/^(https?:|tel:|sms:|mailto:|maps:|geo:)/i.test(targetUrl)) return false;

    if (isNativeIntentUrl(targetUrl)) {
      void openExternal(targetUrl);
      return false;
    }

    const mapLink = resolveMapLink(targetUrl, Platform.OS);
    if (mapLink) {
      void openMapLink(mapLink, Linking).then((opened) => {
        if (!opened) Alert.alert("Unable to open directions", "Check that a maps app or browser is available.");
      });
      return false;
    }

    if (!isTieGuiUrl(targetUrl)) {
      void openExternal(targetUrl);
      return false;
    }

    return true;
  }, []);

  const handleShouldStartLoad = useCallback<NonNullable<WebViewProps["onShouldStartLoadWithRequest"]>>((request) => {
    const targetUrl = request.url || "";
    return handleExternalNavigation(targetUrl);
  }, [handleExternalNavigation]);

  const handleHttpError = useCallback((event: { nativeEvent: { statusCode: number } }) => {
    const status = event.nativeEvent.statusCode;
    if (status >= 400) {
      setErrorMessage(`Unable to load (${status}).`);
    }
  }, []);

  const handleNavigationStateChange = useCallback((state: WebViewNavigation) => {
    setCurrentUrl(state.url || url);
    if (state.loading) {
      setIsLoading(true);
    }
  }, [url]);

  const handleLoadEnd = useCallback(() => {
    setIsLoading(false);
  }, []);

  const handleError = useCallback(() => {
    setIsLoading(false);
    setErrorMessage("Couldn’t load this page.");
  }, []);

  const retry = useCallback(() => {
    setErrorMessage(null);
    setUploadNotice(null);
    setIsLoading(true);
    setRefreshNonce((value) => value + 1);
  }, []);

  const handleWebViewMessage = useCallback<NonNullable<WebViewProps["onMessage"]>>((event) => {
    if (!isTieGuiUrl(event.nativeEvent.url)) return;
    const raw = event.nativeEvent.data;
    if (!raw) return;

    let message: {
      source?: string;
      requestId?: string;
      ok?: boolean;
      payload?: unknown;
      error?: string;
    };

    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }

    if (message?.source !== BRIDGE_SOURCE || typeof message.requestId !== "string") {
      return;
    }

    const pending = pendingBridgeRequestsRef.current.get(message.requestId);
    if (!pending) {
      return;
    }

    clearTimeout(pending.timeoutId);
    pendingBridgeRequestsRef.current.delete(message.requestId);

    if (message.ok) {
      pending.resolve(message.payload);
      return;
    }

    pending.reject(new Error(message.error || "Portal bridge request failed."));
  }, []);

  const callPortalBridge = useCallback(
    (action: NativeBridgeAction, payload: Record<string, unknown>) =>
      new Promise<unknown>((resolve, reject) => {
        if (!webViewRef.current) {
          reject(new Error("Portal view is not ready."));
          return;
        }

        const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
        const timeoutId = setTimeout(() => {
          pendingBridgeRequestsRef.current.delete(requestId);
          reject(new Error("Timed out waiting for portal response."));
        }, 20000);

        pendingBridgeRequestsRef.current.set(requestId, { resolve, reject, timeoutId });
        webViewRef.current.injectJavaScript(buildBridgeScript(action, payload, requestId));
      }),
    [],
  );

  const pickAndUploadPhoto = useCallback(
    async (source: "camera" | "library") => {
      if (!activeJobId || isUploadingPhoto) {
        return;
      }

      try {
        const permission =
          source === "camera"
            ? await ImagePicker.requestCameraPermissionsAsync()
            : await ImagePicker.requestMediaLibraryPermissionsAsync();

        if (!permission.granted) {
          Alert.alert("Permission required", "Please allow photo access to upload job photos.");
          return;
        }

        const pickerResult =
          source === "camera"
            ? await ImagePicker.launchCameraAsync({
                mediaTypes: ["images"],
                quality: 0.85,
                allowsEditing: false,
              })
            : await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ["images"],
                quality: 0.85,
                allowsEditing: false,
                selectionLimit: 1,
              });

        if (pickerResult.canceled || !pickerResult.assets?.[0]) {
          return;
        }

        const asset = pickerResult.assets[0];
        const fileResponse = await fetch(asset.uri);
        const blob = await fileResponse.blob();
        const sizeBytes = blob.size || asset.fileSize || 0;
        const contentType = asset.mimeType || blob.type || guessContentType(asset.fileName) || "";

        if (!sizeBytes || sizeBytes <= 0) {
          throw new Error("Selected photo file is empty.");
        }

        if (sizeBytes > MAX_UPLOAD_BYTES) {
          throw new Error("Photo must be 12MB or smaller.");
        }

        if (!ALLOWED_CONTENT_TYPES.has(contentType)) {
          throw new Error("Unsupported photo type. Use JPEG, PNG, WebP, or HEIC.");
        }

        setIsUploadingPhoto(true);
        setUploadNotice("Uploading photo…");

        const signPayload = (await callPortalBridge("signUpload", {
          leadId: activeJobId,
          contentType,
          sizeBytes,
          originalName: asset.fileName || `job-photo-${Date.now()}.jpg`,
        })) as {
          ok?: boolean;
          uploadUrl: string;
          photoId: string;
        };

        if (!signPayload?.uploadUrl || !signPayload?.photoId || new URL(signPayload.uploadUrl).protocol !== "https:") {
          throw new Error("Upload signing failed.");
        }

        const uploadResponse = await fetch(signPayload.uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": contentType },
          body: blob,
        });

        if (!uploadResponse.ok) {
          throw new Error(`Upload failed (${uploadResponse.status}).`);
        }

        await callPortalBridge("attachPhoto", {
          jobId: activeJobId,
          photoId: signPayload.photoId,
        });

        setUploadNotice("Photo added.");
        webViewRef.current?.reload();
      } catch (error) {
        const message = error instanceof Error ? error.message : "Upload failed.";
        setUploadNotice(message);
      } finally {
        setIsUploadingPhoto(false);
      }
    },
    [activeJobId, callPortalBridge, isUploadingPhoto],
  );

  const showAddPhotoActions = useCallback(() => {
    if (!activeJobId || isUploadingPhoto) {
      return;
    }

    Alert.alert("Add photos", "Choose a photo source.", [
      { text: "Take Photo", onPress: () => void pickAndUploadPhoto("camera") },
      { text: "Choose from Library", onPress: () => void pickAndUploadPhoto("library") },
      { text: "Cancel", style: "cancel" },
    ]);
  }, [activeJobId, isUploadingPhoto, pickAndUploadPhoto]);

  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "left", "right"]}>
      <View style={styles.container}>
        {errorMessage ? (
          <View style={styles.errorState}>
            <Ionicons name="cloud-offline-outline" size={36} color={theme.colors.primary} />
            <Text style={styles.errorTitle} accessibilityRole="header">Connection issue</Text>
            <Text style={styles.errorBody}>
              {errorMessage} Check your connection and try again.
            </Text>
            <Pressable
              accessibilityRole="button"
              style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]}
              onPress={retry}
            >
              <Text style={styles.retryLabel}>Retry</Text>
            </Pressable>
          </View>
        ) : (
          <WebView<WebViewProps>
            key={`${url}-${refreshNonce}`}
            ref={webViewRef}
            source={{ uri: url }}
            style={styles.container}
            containerStyle={styles.container}
            sharedCookiesEnabled
            thirdPartyCookiesEnabled={false}
            allowFileAccess={false}
            mixedContentMode="never"
            domStorageEnabled
            javaScriptEnabled
            pullToRefreshEnabled
            originWhitelist={["*"]}
            setSupportMultipleWindows={false}
            allowsBackForwardNavigationGestures
            bounces={false}
            overScrollMode="never"
            onShouldStartLoadWithRequest={handleShouldStartLoad}
            onOpenWindow={(event) => {
              const targetUrl = event.nativeEvent.targetUrl;
              if (!targetUrl) {
                return;
              }
              if (isTieGuiUrl(targetUrl)) {
                webViewRef.current?.injectJavaScript(
                  `window.location.assign(${JSON.stringify(targetUrl)}); true;`,
                );
                return;
              }
              handleExternalNavigation(targetUrl);
            }}
            onNavigationStateChange={handleNavigationStateChange}
            onHttpError={handleHttpError}
            onError={handleError}
            onLoadEnd={handleLoadEnd}
            onMessage={handleWebViewMessage}
          />
        )}

        {isLoading && !errorMessage ? (
          <View pointerEvents="none" style={styles.loadingOverlay}>
            <View style={styles.loadingStatus} accessibilityLiveRegion="polite">
              <ActivityIndicator size="small" color={theme.colors.primary} />
              <Text style={styles.loadingLabel}>Loading…</Text>
            </View>
          </View>
        ) : null}

        {activeJobId && !errorMessage ? (
          <View pointerEvents="box-none" style={styles.photoOverlayContainer}>
            {uploadNotice ? (
              <View style={styles.photoNotice} accessibilityLiveRegion="polite">
                <Text style={styles.photoNoticeText}>{uploadNotice}</Text>
              </View>
            ) : null}
            <Pressable
              style={({ pressed }) => [styles.addPhotoButton, (pressed || isUploadingPhoto) && styles.pressed]}
              onPress={showAddPhotoActions}
              disabled={isUploadingPhoto}
              accessibilityRole="button"
              accessibilityState={{ disabled: isUploadingPhoto, busy: isUploadingPhoto }}
              accessibilityLabel={isUploadingPhoto ? "Uploading photo" : "Add photos"}
            >
              {isUploadingPhoto ? (
                <ActivityIndicator size="small" color={onAccent} />
              ) : (
                <Ionicons name="camera-outline" size={20} color={onAccent} />
              )}
              <Text style={styles.addPhotoButtonLabel}>
                {isUploadingPhoto ? "Uploading…" : "Add Photos"}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

function makeStyles({ dark, colors }: Theme, onAccent: string) {
  return StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: colors.background,
    },
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    loadingOverlay: {
      ...StyleSheet.absoluteFill,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: dark ? "rgba(23, 32, 30, 0.38)" : "rgba(245, 248, 246, 0.48)",
    },
    loadingStatus: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: 16,
      paddingVertical: 12,
    },
    loadingLabel: {
      color: colors.text,
      fontSize: 14,
      fontWeight: "600",
    },
    errorState: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 24,
      gap: 12,
      backgroundColor: colors.background,
    },
    errorTitle: {
      color: colors.text,
      fontSize: 22,
      letterSpacing: -0.5,
      fontWeight: "700",
    },
    errorBody: {
      color: dark ? "#adbbb4" : "#5e6e67",
      maxWidth: 320,
      textAlign: "center",
      lineHeight: 22,
    },
    retryButton: {
      minHeight: 44,
      minWidth: 120,
      borderRadius: 9,
      backgroundColor: colors.primary,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 18,
      marginTop: 4,
    },
    retryLabel: {
      color: onAccent,
      fontWeight: "700",
      fontSize: 15,
    },
    photoOverlayContainer: {
      ...StyleSheet.absoluteFill,
      justifyContent: "flex-end",
      alignItems: "flex-end",
      // The native tab navigator already reserves space for its bar and bottom inset.
      paddingHorizontal: 16,
      paddingBottom: 16,
      gap: 8,
    },
    addPhotoButton: {
      minHeight: 48,
      minWidth: 132,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 10,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      backgroundColor: colors.primary,
      shadowColor: "#10231d",
      shadowOpacity: 0.16,
      shadowRadius: 6,
      shadowOffset: { width: 0, height: 3 },
      elevation: 3,
    },
    pressed: {
      opacity: 0.82,
    },
    addPhotoButtonLabel: {
      color: onAccent,
      fontWeight: "600",
      fontSize: 14,
    },
    photoNotice: {
      maxWidth: 260,
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 8,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
    },
    photoNoticeText: {
      color: colors.text,
      fontSize: 14,
      lineHeight: 20,
    },
  });
}
