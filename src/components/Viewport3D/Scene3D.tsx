import React, { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import { Canvas } from '@react-three/fiber';
import {
  ContactShadows,
  Environment,
  Grid,
  Html,
  Lightformer,
  Line,
  OrbitControls,
} from '@react-three/drei';
import { Moon, Pause, Play, Sun } from 'lucide-react';
import {
  HouseScenario,
  ScenarioThermalReport,
  SelectionTarget,
  SurfaceResult,
  SurfaceSlot,
  ViewColorMode,
} from '../../types/thermal';
import { HouseVolumeMesh } from './HouseVolumeMesh';
import { HeatmapLegend } from './HeatmapLegend';
import { getProceduralPbrSet } from './proceduralTextures';
import {
  computeSolarArcPoints,
  computeSolarPosition3D,
  getLatitudeForDepartment,
  SolarPosition3D,
  SolarSeasonPreset,
} from '../../engine/solarPath';

const SUN_DOME_RADIUS = 13.5;

function formatSolarHour(h: number): string {
  const hh = Math.floor(h);
  const mm = Math.round((h - hh) * 60);
  return `${hh}h${mm === 0 ? '00' : String(mm).padStart(2, '0')}`;
}

interface SunPathDomeProps {
  latitudeDeg: number;
  activeSeason: SolarSeasonPreset;
  sunPos: SolarPosition3D;
}

const SunPathDome: React.FC<SunPathDomeProps> = ({ latitudeDeg, activeSeason, sunPos }) => {
  const arcs = useMemo(() => {
    const seasons: Array<{ id: SolarSeasonPreset; label: string; color: string }> = [
      { id: 'summer', label: '21 juin', color: '#fb923c' },
      { id: 'equinox', label: 'Équinoxe', color: '#fde047' },
      { id: 'winter', label: '21 déc.', color: '#38bdf8' },
    ];
    return seasons.map((s) => {
      const pts = computeSolarArcPoints(latitudeDeg, s.id, SUN_DOME_RADIUS, 0.25);
      const lineCoords: Array<[number, number, number]> = pts.map((p) => [
        p.pos.x,
        Math.max(0.05, p.pos.y),
        p.pos.z,
      ]);
      const noonPt = pts.find((p) => Math.abs(p.hour - 12) < 0.01) ?? pts[Math.floor(pts.length / 2)];
      return { ...s, pts, lineCoords, noonPt };
    });
  }, [latitudeDeg]);

  const activeArc = arcs.find((a) => a.id === activeSeason);
  const hourMarkers = useMemo(() => {
    if (!activeArc) return [];
    return activeArc.pts.filter(
      (p) => Math.abs(p.hour - Math.round(p.hour)) < 0.01 && Math.round(p.hour) % 2 === 0
    );
  }, [activeArc]);

  return (
    <group>
      {/* 3 arcs astronomiques dans le ciel (solstices été/hiver + équinoxe) */}
      {arcs.map((arc) => {
        if (arc.lineCoords.length < 2) return null;
        const isActive = arc.id === activeSeason;
        return (
          <group key={arc.id}>
            <Line
              points={arc.lineCoords}
              color={arc.color}
              lineWidth={isActive ? 2.6 : 1.2}
              transparent
              opacity={isActive ? 0.92 : 0.35}
              dashed={!isActive}
              dashSize={0.45}
              gapSize={0.35}
            />
            {arc.noonPt && (
              <Html
                position={[arc.noonPt.pos.x, arc.noonPt.pos.y + 0.55, arc.noonPt.pos.z]}
                center
                style={{ pointerEvents: 'none' }}
              >
                <div
                  className={`px-1.5 py-0.5 rounded text-[9px] font-mono whitespace-nowrap border ${
                    isActive
                      ? 'bg-slate-950/90 text-white border-amber-400/70 font-bold'
                      : 'bg-slate-950/65 text-slate-400 border-slate-700/60'
                  }`}
                >
                  {arc.label} ({Math.round(arc.noonPt.pos.altitudeDeg)}°)
                </div>
              </Html>
            )}
          </group>
        );
      })}

      {/* Repères horaires sur la courbe active */}
      {hourMarkers.map((m) => (
        <group key={`h_${m.hour}`} position={[m.pos.x, Math.max(0.08, m.pos.y), m.pos.z]}>
          <mesh>
            <sphereGeometry args={[0.13, 12, 12]} />
            <meshBasicMaterial color={activeArc?.color ?? '#fde047'} />
          </mesh>
          {Math.round(m.hour) !== 12 && (
            <Html position={[0, 0.38, 0]} center style={{ pointerEvents: 'none' }}>
              <span className="text-[9px] font-mono text-slate-200 bg-slate-950/75 px-1 rounded">
                {Math.round(m.hour)}h
              </span>
            </Html>
          )}
        </group>
      ))}

      {/* Sphère solaire lumineuse + rayon vers la maison */}
      {sunPos.isDaylight && (
        <group>
          <mesh position={[sunPos.x, sunPos.y, sunPos.z]}>
            <sphereGeometry args={[0.58, 24, 24]} />
            <meshBasicMaterial color="#fef08a" />
          </mesh>
          <mesh position={[sunPos.x, sunPos.y, sunPos.z]}>
            <sphereGeometry args={[0.92, 24, 24]} />
            <meshBasicMaterial color="#fbbf24" transparent opacity={0.28} />
          </mesh>
          <Line
            points={[
              [sunPos.x, sunPos.y, sunPos.z],
              [0, 2.0, 0],
            ]}
            color="#fde047"
            lineWidth={1.1}
            transparent
            opacity={0.42}
            dashed
            dashSize={0.5}
            gapSize={0.45}
          />
        </group>
      )}
    </group>
  );
};

interface Props {
  scenario: HouseScenario;
  report: ScenarioThermalReport;
  selection: SelectionTarget;
  viewColorMode: ViewColorMode;
  showLabels3D: boolean;
  transparentRoof: boolean;
  onSelect: (target: SelectionTarget) => void;
  onChangeColorMode: (mode: ViewColorMode) => void;
  onToggleLabels: () => void;
  onToggleTransparentRoof: () => void;
  onAddVolume: (heated: boolean) => void;
}

const CompassRose: React.FC = () => {
  const radius = 11.2;
  const dirs: Array<{ label: string; angleDeg: number; primary?: boolean; north?: boolean }> = [
    { label: 'N', angleDeg: 0, primary: true, north: true },
    { label: 'NE', angleDeg: 45 },
    { label: 'E', angleDeg: 90, primary: true },
    { label: 'SE', angleDeg: 135 },
    { label: 'S', angleDeg: 180, primary: true },
    { label: 'SO', angleDeg: 225 },
    { label: 'O', angleDeg: 270, primary: true },
    { label: 'NO', angleDeg: 315 },
  ];

  // 36 graduations (tous les 10°) autour de l'anneau
  const ticks = useMemo(() => {
    const pts: Array<{ x1: number; z1: number; x2: number; z2: number; major: boolean }> = [];
    for (let deg = 0; deg < 360; deg += 15) {
      const rad = (deg * Math.PI) / 180;
      const major = deg % 45 === 0;
      const rIn = major ? radius - 0.65 : radius - 0.35;
      pts.push({
        x1: Math.sin(rad) * rIn,
        z1: -Math.cos(rad) * rIn,
        x2: Math.sin(rad) * radius,
        z2: -Math.cos(rad) * radius,
        major,
      });
    }
    return pts;
  }, [radius]);

  return (
    <group position={[0, 0.02, 0]}>
      {/* Anneau de boussole au sol */}
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[radius - 0.06, radius + 0.06, 96]} />
        <meshBasicMaterial color="#334155" side={THREE.DoubleSide} transparent opacity={0.75} />
      </mesh>

      {/* Flèche rouge indiquant le Nord géographique (-Z) */}
      <mesh position={[0, 0.01, -(radius - 1.1)]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.45, 3]} />
        <meshBasicMaterial color="#f43f5e" side={THREE.DoubleSide} />
      </mesh>

      {/* Graduations */}
      {ticks.map((t, i) => {
        const len = Math.hypot(t.x2 - t.x1, t.z2 - t.z1);
        const mx = (t.x1 + t.x2) / 2;
        const mz = (t.z1 + t.z2) / 2;
        const rotY = Math.atan2(t.x2 - t.x1, t.z2 - t.z1);
        return (
          <mesh key={i} position={[mx, 0.005, mz]} rotation={[0, rotY, 0]}>
            <boxGeometry args={[t.major ? 0.08 : 0.04, 0.01, len]} />
            <meshBasicMaterial color={t.major ? '#64748b' : '#334155'} />
          </mesh>
        );
      })}

      {/* Repères cardinaux N / NE / E / SE / S / SO / O / NO */}
      {dirs.map((d) => {
        const rad = (d.angleDeg * Math.PI) / 180;
        const x = Math.sin(rad) * (radius + 0.95);
        const z = -Math.cos(rad) * (radius + 0.95);
        return (
          <Html key={d.label} position={[x, 0.08, z]} center style={{ pointerEvents: 'none' }}>
            <div
              className={`rounded-full flex items-center justify-center font-bold border ${
                d.north
                  ? 'w-7 h-7 text-xs bg-rose-500/25 text-rose-300 border-rose-500/60 shadow'
                  : d.primary
                  ? 'w-6 h-6 text-[11px] bg-slate-900/80 text-slate-200 border-slate-600/70'
                  : 'px-1.5 py-0.5 text-[9px] bg-slate-950/70 text-slate-500 border-slate-800'
              }`}
            >
              {d.label}
            </div>
          </Html>
        );
      })}
    </group>
  );
};

export const Scene3D: React.FC<Props> = ({
  scenario,
  report,
  selection,
  viewColorMode,
  showLabels3D,
  transparentRoof,
  onSelect,
  onChangeColorMode,
  onToggleLabels,
  onToggleTransparentRoof,
  onAddVolume,
}) => {
  const [solarSeason, setSolarSeason] = useState<SolarSeasonPreset>('summer');
  const [studioDark, setStudioDark] = useState<boolean>(false);
  const [solarHour, setSolarHour] = useState<number>(15.0);
  const [showSunPath, setShowSunPath] = useState<boolean>(false);
  const [animateSun, setAnimateSun] = useState<boolean>(false);

  const groundPbr = useMemo(() => getProceduralPbrSet('concrete_ground'), []);
  const latitudeDeg = useMemo(
    () => getLatitudeForDepartment(scenario.climate.departmentCode),
    [scenario.climate.departmentCode]
  );

  // Animation fluide de la course du soleil sur la journée
  useEffect(() => {
    if (!animateSun) return;
    let rafId = 0;
    let lastTs = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      setSolarHour((prev) => {
        const next = prev + dt * 1.45; // ~1,45 heure solaire / seconde
        return next > 20.0 ? 5.0 : next;
      });
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [animateSun]);

  const sunPos = useMemo(
    () => computeSolarPosition3D(latitudeDeg, solarSeason, solarHour, SUN_DOME_RADIUS),
    [latitudeDeg, solarSeason, solarHour]
  );

  // Calcul dynamique de l'ambiance lumineuse selon la vraie hauteur du soleil (ou mode Studio sombre)
  const lighting = useMemo(() => {
    if (studioDark) {
      return {
        bg: '#0b1120',
        fog: '#0b1120',
        groundColor: '#111827',
        gridCell: '#1e293b',
        gridSection: '#334155',
        sunPos: [15, 22, 12] as [number, number, number],
        sunColor: '#e2e8f0',
        sunIntensity: 1.4,
        ambientIntensity: 0.45,
        hemiSky: '#bae6fd',
        hemiGround: '#1e293b',
        hemiIntensity: 0.5,
        fillPos: [-14, 10, -10] as [number, number, number],
        fillColor: '#60a5fa',
        fillIntensity: 0.4,
        envIntensity: 0.55,
        skyTopColor: '#38bdf8',
        skyHorizonColor: '#1e293b',
      };
    }

    const alt = sunPos.altitudeDeg;
    const isNight = alt <= 0;
    const isGolden = alt > 0 && alt < 18;
    const elevFactor = Math.max(0, Math.min(1, alt / 55));

    const lightDist = 1.6;
    const dirPos: [number, number, number] = isNight
      ? [-10, 14, -10]
      : [sunPos.x * lightDist, Math.max(2.0, sunPos.y * lightDist), sunPos.z * lightDist];

    return {
      bg: isNight ? '#0d1526' : isGolden ? '#1b263b' : '#1d3147',
      fog: isNight ? '#0d1526' : isGolden ? '#1b263b' : '#1d3147',
      groundColor: isNight ? '#172030' : isGolden ? '#343f4e' : '#3a4a5a',
      gridCell: isNight ? '#243144' : '#47596b',
      gridSection: isNight ? '#334155' : '#64748b',
      sunPos: dirPos,
      sunColor: isNight ? '#60a5fa' : isGolden ? '#ffd6a5' : '#fff6e5',
      sunIntensity: isNight ? 0.35 : 1.3 + elevFactor * 1.15,
      ambientIntensity: isNight ? 0.28 : 0.32 + elevFactor * 0.1,
      hemiSky: isNight ? '#334155' : isGolden ? '#cbd5f5' : '#dff1ff',
      hemiGround: isNight ? '#0f172a' : '#3b4450',
      hemiIntensity: isNight ? 0.35 : 0.62 + elevFactor * 0.18,
      fillPos: [-dirPos[0] * 0.7, 11, -dirPos[2] * 0.7] as [number, number, number],
      fillColor: '#93c5fd',
      fillIntensity: isNight ? 0.25 : 0.48,
      envIntensity: isNight ? 0.35 : 0.75 + elevFactor * 0.22,
      skyTopColor: isNight ? '#1e3a8a' : '#93c5fd',
      skyHorizonColor: isNight ? '#0f172a' : isGolden ? '#fdba74' : '#f8fafc',
    };
  }, [studioDark, sunPos]);

  const orientationDeg = scenario.orientationDeg ?? 0;
  const orientationRadY = -(orientationDeg * Math.PI) / 180;

  const resultsByVolume = useMemo(() => {
    const map = new Map<string, Map<SurfaceSlot, SurfaceResult>>();
    for (const v of report.volumes) {
      const sMap = new Map<SurfaceSlot, SurfaceResult>();
      for (const s of v.surfaces) {
        sMap.set(s.slot, s);
      }
      map.set(v.volumeId, sMap);
    }
    return map;
  }, [report]);

  return (
    <div className="relative w-full h-full bg-slate-950 overflow-hidden">
      <HeatmapLegend
        viewColorMode={viewColorMode}
        showLabels3D={showLabels3D}
        transparentRoof={transparentRoof}
        onChangeColorMode={onChangeColorMode}
        onToggleLabels={onToggleLabels}
        onToggleTransparentRoof={onToggleTransparentRoof}
        onAddVolume={onAddVolume}
      />

      {/* Contrôle Course du Soleil & Ensoleillement 3D (en bas à droite) */}
      <div className="absolute bottom-3 right-3 z-10 bg-slate-900/92 backdrop-blur-md border border-slate-700/80 rounded-xl p-2 shadow-xl space-y-2 min-w-[275px]">
        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-0.5 bg-slate-950/80 p-0.5 rounded-lg border border-slate-800">
            {(
              [
                { id: 'summer', label: '21 Juin' },
                { id: 'equinox', label: 'Équin.' },
                { id: 'winter', label: '21 Déc.' },
              ] as Array<{ id: SolarSeasonPreset; label: string }>
            ).map((s) => (
              <button
                key={s.id}
                onClick={() => {
                  setStudioDark(false);
                  setSolarSeason(s.id);
                }}
                className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
                  !studioDark && solarSeason === s.id
                    ? 'bg-amber-400 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800'
                }`}
              >
                {s.label}
              </button>
            ))}
            <button
              onClick={() => {
                setStudioDark(true);
                setAnimateSun(false);
              }}
              title="Éclairage studio sombre neutre"
              className={`p-1 rounded-md text-[11px] transition-colors ${
                studioDark
                  ? 'bg-sky-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            onClick={() => {
              setStudioDark(false);
              setShowSunPath((v) => !v);
            }}
            title="Afficher / masquer la voûte et les 3 arcs de course du soleil dans le ciel 3D"
            className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
              showSunPath && !studioDark
                ? 'bg-amber-500/20 text-amber-200 border-amber-400/60'
                : 'bg-slate-950 text-slate-300 border-slate-700 hover:border-slate-500'
            }`}
          >
            <Sun className="w-3.5 h-3.5 text-amber-400" />
            Course
          </button>
        </div>

        {!studioDark && (
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  setShowSunPath(true);
                  setAnimateSun((v) => !v);
                }}
                title={animateSun ? 'Mettre en pause le soleil' : 'Animer la course du soleil sur la journée'}
                className={`p-1 rounded-md border transition-colors ${
                  animateSun
                    ? 'bg-amber-400 text-slate-950 border-amber-300'
                    : 'bg-slate-950 text-amber-300 border-slate-700 hover:bg-slate-800'
                }`}
              >
                {animateSun ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              </button>
              <input
                type="range"
                min={5}
                max={20}
                step={0.25}
                value={solarHour}
                onChange={(e) => {
                  setAnimateSun(false);
                  setSolarHour(parseFloat(e.target.value));
                }}
                className="flex-1"
              />
              <span className="text-[11px] font-mono font-bold text-amber-300 w-10 text-right">
                {formatSolarHour(solarHour)}
              </span>
            </div>
            <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 px-0.5">
              <span>Lat. {latitudeDeg.toFixed(1)}°N</span>
              <span>
                {sunPos.isDaylight
                  ? `Haut. ${Math.round(sunPos.altitudeDeg)}° · Az. ${Math.round(sunPos.azimuthDeg)}°`
                  : 'Soleil sous l’horizon (nuit)'}
              </span>
            </div>
          </div>
        )}
      </div>

      <Canvas
        shadows
        dpr={[1, 2]}
        gl={{
          antialias: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.06,
        }}
        camera={{ position: [14, 11, 15], fov: 42, near: 0.2, far: 200 }}
        onPointerMissed={() => onSelect({ kind: 'global' })}
      >
        <color attach="background" args={[lighting.bg]} />
        <fog attach="fog" args={[lighting.fog, 36, 88]} />

        {/* Environnement procédural 100% local pour reflets réalistes sur vitrages et couvertines */}
        <Environment resolution={256} environmentIntensity={lighting.envIntensity}>
          <Lightformer
            form="rect"
            intensity={2.2}
            color={lighting.skyTopColor}
            position={[0, 12, 0]}
            rotation={[Math.PI / 2, 0, 0]}
            scale={[28, 28, 1]}
          />
          <Lightformer
            form="circle"
            intensity={3.5}
            color={lighting.sunColor}
            position={lighting.sunPos}
            scale={7}
          />
          <Lightformer
            form="ring"
            intensity={1.1}
            color={lighting.skyHorizonColor}
            position={[0, 3, 18]}
            scale={[24, 8, 1]}
          />
          <Lightformer
            form="rect"
            intensity={0.5}
            color={lighting.hemiGround}
            position={[0, -6, 0]}
            rotation={[-Math.PI / 2, 0, 0]}
            scale={[30, 30, 1]}
          />
        </Environment>

        {/* Éclairage solaire directionnel haute définition + rebond ciel/sol */}
        <ambientLight intensity={lighting.ambientIntensity} />
        <hemisphereLight
          args={[lighting.hemiSky, lighting.hemiGround, lighting.hemiIntensity]}
        />
        <directionalLight
          position={lighting.sunPos}
          color={lighting.sunColor}
          intensity={lighting.sunIntensity}
          castShadow
          shadow-mapSize-width={2048}
          shadow-mapSize-height={2048}
          shadow-bias={-0.00035}
          shadow-normalBias={0.028}
          shadow-camera-near={2}
          shadow-camera-far={65}
          shadow-camera-left={-18}
          shadow-camera-right={18}
          shadow-camera-top={18}
          shadow-camera-bottom={-18}
        />
        <directionalLight
          position={lighting.fillPos}
          intensity={lighting.fillIntensity}
          color={lighting.fillColor}
        />

        {/* Sol architectural mat texturé recevant les vraies ombres portées du soleil */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.025, 0]} receiveShadow>
          <circleGeometry args={[46, 64]} />
          <meshStandardMaterial
            color={lighting.groundColor}
            map={groundPbr.map}
            bumpMap={groundPbr.bumpMap}
            bumpScale={0.015}
            roughnessMap={groundPbr.roughnessMap}
            roughness={0.94}
            metalness={0.0}
          />
        </mesh>

        {/* Grille métrique discrète au sol */}
        <Grid
          position={[0, -0.008, 0]}
          args={[36, 36]}
          cellSize={1}
          cellThickness={0.45}
          cellColor={lighting.gridCell}
          sectionSize={5}
          sectionThickness={0.9}
          sectionColor={lighting.gridSection}
          fadeDistance={32}
          fadeStrength={1.35}
        />

        <ContactShadows
          position={[0, 0.004, 0]}
          opacity={0.42}
          scale={28}
          blur={1.7}
          far={10}
        />

        <CompassRose />

        {/* Course astronomique du soleil dans le ciel (solstices + équinoxe + sphère solaire) */}
        {showSunPath && !studioDark && (
          <SunPathDome
            latitudeDeg={latitudeDeg}
            activeSeason={solarSeason}
            sunPos={sunPos}
          />
        )}

        {/* Ensemble des volumes de la maison tournant sur l'axe vertical */}
        <group rotation={[0, orientationRadY, 0]}>
          {scenario.volumes.map((vol) => (
            <HouseVolumeMesh
              key={vol.id}
              volume={vol}
              allVolumes={scenario.volumes}
              surfaceResultsMap={resultsByVolume.get(vol.id) ?? new Map()}
              selection={selection}
              viewColorMode={viewColorMode}
              showLabels3D={showLabels3D}
              transparentRoof={transparentRoof}
              onSelect={onSelect}
            />
          ))}
        </group>

        <OrbitControls
          makeDefault
          target={[0, 2.2, 0]}
          minDistance={5}
          maxDistance={45}
          maxPolarAngle={Math.PI / 2 - 0.04}
          enableDamping
          dampingFactor={0.08}
        />
      </Canvas>
    </div>
  );
};
