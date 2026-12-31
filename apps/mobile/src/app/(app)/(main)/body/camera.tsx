import { CameraView, useCameraPermissions } from 'expo-camera';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Image, StyleSheet, View, useWindowDimensions } from 'react-native';
import { PHOTO_POSES, PHOTOS, localIsoTime } from '@swole/shared';
import { usePhotoKey, usePhotos, useOpenedPhoto } from '../../../../features/photos/hooks';
import { HealthDataGate } from '../../../../features/lifestyle/HealthDataGate';
import { PhotoGate } from '../../../../features/photos/PhotoGate';
import { POSE_LABEL } from '../../../../features/photos/poses';
import { discardPicture, kickPhotoQueue, photoFiles, photoQueue, preparePicture } from '../../../../features/photos/service';
import { keepPhoto } from '../../../../features/photos/store';
import type { PoseId } from '../../../../theme/bodyArt';
import { PoseArt, THEMES, Themed, useTheme } from '../../../../theme/ThemeProvider';
import { PrimaryButton } from '../../../../ui/Button';
import { Chip } from '../../../../ui/Chip';
import { Screen } from '../../../../ui/Screen';
import { Body, Figure, Label } from '../../../../ui/Text';
import { notices } from '../../../../ui/notice/notices';
import { useUserScope } from '../../../../user/UserScope';
import { ChipWrap } from '../../../../ui/ChipWrap';
import { pageEdge } from '../../../../ui/page';
import { failed } from '../../../../ui/notice/notSaved';
import { Said } from '../../../../lib/said';

type Pose = (typeof PHOTO_POSES)[number];

/** How long a phone's camera gets for one picture. Its module never answers when the camera isn't there: not started yet, or gone meanwhile. */
const CAPTURE_MS = 20_000;
/** The picture, or the failure said when it takes longer: one that comes after that is nobody's, so its plain file goes. */
function inTime<T extends { uri: string }>(picture: Promise<T>): Promise<T> {
  return new Promise((yes, no) => {
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      no(new Said('The camera didn’t answer. Try again.'));
    }, CAPTURE_MS);
    picture.then(
      (p) => (late ? void discardPicture(p.uri) : yes(p)),
      no,
    ).finally(() => clearTimeout(timer));
  });
}

/**
 * The progress photo camera (lifestyle B-4, 2.7): the pose's outline and the last photo of that pose
 * at 30% opacity over the live view, so pose and distance match; a thirds grid; a self-timer; pose
 * buttons that move on by themselves, so a three-pose session takes under 60 s. A picture is resized,
 * stripped of metadata, sealed and written to the app's private files before anything else sees it;
 * it never reaches the gallery.
 */
export default function CameraScreen() {
  return (
    <Screen scroll={false}>
      {/* A photo is health data: without the consent record_body_photo refuses it, so the camera waits for it. */}
      <HealthDataGate>
        <PhotoGate>
          <Camera />
        </PhotoGate>
      </HealthDataGate>
    </Screen>
  );
}

function Camera() {
  const t = useTheme();
  const { engine } = useUserScope();
  const params = useLocalSearchParams<{ pose?: Pose }>();
  const [permission, ask] = useCameraPermissions();
  const [pose, setPose] = useState<Pose>(params.pose ?? 'front');
  const [facing, setFacing] = useState<'back' | 'front'>('back');
  const [grid, setGrid] = useState(true);
  const [timer, setTimer] = useState<number>(0);
  const [count, setCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  /** The live view: a picture asked for before it is 'on' never comes. */
  const [view, setView] = useState<'starting' | 'on' | 'failed'>('starting');
  const [taken, setTaken] = useState<Pose[]>([]);
  const key = usePhotoKey();
  const camera = useRef<CameraView>(null);
  const { width } = useWindowDimensions();
  const height = (width * 4) / 3;
  const last = usePhotos(pose)[0] ?? null;
  const overlay = useOpenedPhoto(last);

  // The self-timer's count down, one second a step.
  useEffect(() => {
    if (count == null) return;
    if (count === 0) {
      setCount(null);
      void shoot();
      return;
    }
    const id = setTimeout(() => setCount(count - 1), 1000);
    return () => clearTimeout(id);
  }, [count]); // eslint-disable-line react-hooks/exhaustive-deps

  const shoot = async () => {
    if (busy || !key) return;
    setBusy(true);
    try {
      if (!camera.current) throw new Said('The camera isn’t open. Go back and open it again.');
      const pic = await inTime(camera.current.takePictureAsync({ quality: 1, exif: false }));
      const { jpeg, width: w, height: h } = await preparePicture(pic.uri, pic.width, pic.height);
      const id = engine.uuid();
      await keepPhoto({ owner: engine.owner, item: { photoId: id, at: localIsoTime(engine.now()), pose, width: w, height: h }, jpeg, key, files: photoFiles(engine.owner), queue: photoQueue(engine) });
      kickPhotoQueue(engine);
      const done = [...new Set([...taken, pose])];
      setTaken(done);
      const next = PHOTO_POSES.find((p) => !done.includes(p));
      if (next) setPose(next);
    } catch (e) {
      notices.show({ key: 'photo:take', group: 'photos', title: "That photo didn't save", body: failed('taking a photo', e) });
    } finally {
      setBusy(false);
    }
  };

  if (!permission) return null;
  if (!permission.granted)
    return (
      <View style={{ gap: t.space.md, padding: t.space.lg }}>
        <Body>Swole needs the camera for progress photos. They stay inside the app, sealed, and never go to your gallery.</Body>
        <PrimaryButton label="Allow camera" onPress={() => void ask()} />
      </View>
    );
  const allDone = PHOTO_POSES.every((p) => taken.includes(p));
  return (
    // The picture runs from edge to edge of the phone; what is under it keeps the page's margin.
    <View style={{ flex: 1, gap: t.space.md, marginHorizontal: -pageEdge(t) }}>
      <View style={{ width, height, overflow: 'hidden' }}>
        <CameraView ref={camera} style={StyleSheet.absoluteFill} facing={facing} mode="picture" animateShutter={false} onCameraReady={() => setView('on')} onMountError={() => setView('failed')} />
        {overlay.kind === 'ok' ? <Image source={{ uri: overlay.uri }} style={[StyleSheet.absoluteFill, { opacity: PHOTOS.overlayOpacity }]} resizeMode="cover" /> : null}
        {/* Lines on a live picture are light in every theme: a dark one is lost in a dim room. */}
        <Themed theme={OVER_PICTURE}>
          <Guides pose={pose} grid={grid} count={count} width={width} height={height} />
        </Themed>
      </View>
      <View style={{ paddingHorizontal: pageEdge(t), gap: t.space.md }}>
        <ChipWrap label="Pose">
          {PHOTO_POSES.map((p) => (
            <Chip key={p} label={`${POSE_LABEL[p]}${taken.includes(p) ? ' ✓' : ''}`} active={pose === p} onPress={() => setPose(p)} />
          ))}
        </ChipWrap>
        <ChipWrap>
          <Chip label="Timer off" active={timer === 0} onPress={() => setTimer(0)} />
          {PHOTOS.timerSeconds.map((s) => (
            <Chip key={s} label={`${s} s`} active={timer === s} onPress={() => setTimer(s)} />
          ))}
          <Chip label="Grid" active={grid} onPress={() => setGrid(!grid)} />
          <Chip label={facing === 'back' ? 'Front camera' : 'Back camera'} glyph="swap" disabled={busy || count != null} onPress={() => (setView('starting'), setFacing(facing === 'back' ? 'front' : 'back'))} />
        </ChipWrap>
        <Label>{view === 'failed' ? `The ${facing} camera didn’t open. Use the other one, or go back and open this again.` : last ? `Line up with your last ${POSE_LABEL[pose].toLowerCase()} photo, shown faintly.` : `Stand inside the outline for your first ${POSE_LABEL[pose].toLowerCase()} photo.`}</Label>
        {allDone ? (
          <PrimaryButton label="Done" onPress={() => router.back()} />
        ) : (
          <PrimaryButton label={busy ? 'Saving…' : `Take ${POSE_LABEL[pose].toLowerCase()}`} busy={busy} disabled={view !== 'on' || busy || count != null} onPress={() => (timer ? setCount(timer) : void shoot())} />
        )}
      </View>
    </View>
  );
}

/** Volt: light, bright lines. */
const OVER_PICTURE = THEMES[0];

/** What is drawn over the live view: the pose to stand in, the grid, the self-timer's count. */
function Guides({ pose, grid, count, width, height }: { pose: PoseId; grid: boolean; count: number | null; width: number; height: number }) {
  const t = useTheme();
  const middle = [StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }] as const;
  return (
    <>
      <View style={middle} pointerEvents="none">
        <PoseArt pose={pose} width={width * 0.8} height={height * 0.92} color={t.colors.accent} />
      </View>
      {grid ? <Grid width={width} height={height} /> : null}
      {count != null ? (
        <View style={middle} pointerEvents="none">
          <Figure size={t.type.hero * 2}>{String(count)}</Figure>
        </View>
      ) : null}
    </>
  );
}

/** The guide grid over the live view (PHOTOS.gridLines: thirds). */
function Grid({ width, height }: { width: number; height: number }) {
  const t = useTheme();
  const n = PHOTOS.gridLines;
  const lines = Array.from({ length: n - 1 }, (_, i) => (i + 1) / n);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {lines.map((f) => (
        <View key={`v${f}`} style={{ position: 'absolute', left: width * f, top: 0, width: StyleSheet.hairlineWidth, height, backgroundColor: t.colors.edge }} />
      ))}
      {lines.map((f) => (
        <View key={`h${f}`} style={{ position: 'absolute', top: height * f, left: 0, height: StyleSheet.hairlineWidth, width, backgroundColor: t.colors.edge }} />
      ))}
    </View>
  );
}
