import React, { useMemo, useState } from 'react';
import {
  Eye,
  Info,
  CheckCircle2,
  Sparkles,
  ArrowRight,
  Maximize2,
  Layers,
  HelpCircle,
} from 'lucide-react';
import {
  VisualLearningData,
  VisualDiagramNode,
  VisualDiagramConnection,
} from '../../../shared/types';
import { resolveDiagram } from '../../../shared/utils/illustrations';
import { sanitizeSvgForBrowser } from './VisualQuestionCard';

export interface VisualDiagramNodeItem {
  id: string;
  label: string;
  role?: string;
  description?: string;
  x?: number;
  y?: number;
  color?: string;
  icon?: string;
}

export interface VisualDiagramConnectionItem {
  from: string;
  to: string;
  label?: string;
  style?: 'solid' | 'dashed';
}

export interface VisualDiagramViewerProps {
  data?: VisualLearningData | null;
  /** Fallback properties if full VisualLearningData is not supplied */
  title?: string;
  description?: string;
  visualType?: 'annotated_diagram' | 'process_flow' | 'concept_map' | 'comparison_chart' | 'cycle_diagram' | 'cause_and_effect' | 'classification_tree';
  imageUrl?: string;
  svgMarkup?: string;
  onGenerateSvg?: () => void;
  generatingSvg?: boolean;
  nodes?: VisualDiagramNodeItem[] | VisualDiagramNode[];
  connections?: VisualDiagramConnectionItem[] | VisualDiagramConnection[];
  instructions?: string;
  inspectionTasks?: string[];
  challenge?: {
    prompt: string;
    targetNodeId: string;
    options: { id: string; label: string }[];
  };
  className?: string;
}

export const VisualDiagramViewer: React.FC<VisualDiagramViewerProps> = ({
  data,
  title: propTitle,
  description: propDescription,
  visualType: propVisualType,
  imageUrl: propImageUrl,
  svgMarkup: propSvgMarkup,
  onGenerateSvg,
  generatingSvg = false,
  nodes: propNodes,
  connections: propConnections,
  instructions: propInstructions,
  inspectionTasks: propInspectionTasks,
  challenge: propChallenge,
  className = '',
}) => {
  // Resolve effective data from props or VisualLearningData
  const title = data?.title || propTitle || 'Interactive Visual Diagram';
  const description = data?.description || propDescription || 'Interactive structural model with inspection hotspots.';
  const visualType = data?.visualType || propVisualType || 'annotated_diagram';
  const effectiveImageUrl = (data as any)?.imageUrl || (data as any)?.illustrationUrl || propImageUrl;
  const safeCustomSvg = sanitizeSvgForBrowser(propSvgMarkup || (data as any)?.svgMarkup);
  const instructions =
    data?.instructions ||
    propInstructions ||
    'Click on any glowing hotspot or node on the diagram to inspect its functional role.';
  const inspectionTasks = data?.inspectionTasks || propInspectionTasks || [];
  const challenge = data?.challenge || propChallenge;

  const isSafeLocalOrDataImage =
    typeof effectiveImageUrl === 'string' &&
    (effectiveImageUrl.startsWith('data:image/') ||
      effectiveImageUrl.startsWith('/') ||
      effectiveImageUrl.includes('localhost'));
  const [viewMode, setViewMode] = useState<'schematic' | 'illustration'>(
    isSafeLocalOrDataImage ? 'illustration' : 'schematic'
  );
  const [imageError, setImageError] = useState(false);

  // Resolve positions with the shared visual engine: artwork hotspots when an illustration fits,
  // otherwise a collision-free automatic layout. Never relies on the AI's coordinates being sound.
  const rawNodes: any[] = data?.nodes || propNodes || [];
  const rawConnsInput: any[] = data?.connections || propConnections || [];
  const resolved = useMemo(
    () => resolveDiagram(`${title} ${description}`, rawNodes.map((n: any) => ({ ...n, label: n.label || n.name })), rawConnsInput),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [title, description, JSON.stringify(rawNodes), JSON.stringify(rawConnsInput)]
  );
  const illustration = resolved.illustration;
  const roleFor = (id: string, label: string) => {
    const raw = rawNodes.find((n: any) => (n.id || '') === id || (n.label || n.name) === label);
    return raw?.role as string | undefined;
  };
  const nodes: VisualDiagramNode[] = resolved.nodes.map((n, idx) => ({
    id: n.id,
    label: n.label,
    role: roleFor(n.id, n.label) || (idx === 0 ? 'Key part' : 'Part'),
    description: n.description || 'One of the key parts of this diagram.',
    x: n.x,
    y: n.y,
    color: n.color,
  }));

  // Normalize connections
  const rawConns: any[] = illustration ? [] : resolved.edges;
  const connections: VisualDiagramConnection[] =
    illustration ? [] : rawConns.length > 0
      ? rawConns.map((c: any) => ({
          from: c.from || c.fromId || '',
          to: c.to || c.toId || '',
          label: c.label || '',
          style: c.style || 'solid',
        }))
      : nodes.length >= 2 && visualType === 'process_flow'
      ? nodes.slice(0, nodes.length - 1).map((n, i) => ({
          from: n.id,
          to: nodes[i + 1].id,
          label: visualType === 'process_flow' ? 'flows to' : 'connects to',
          style: 'solid' as const,
        }))
      : [];

  const [selectedNodeId, setSelectedNodeId] = useState<string>(nodes[0]?.id || '');
  const [inspectedIds, setInspectedIds] = useState<string[]>(nodes[0] ? [nodes[0].id] : []);
  const [challengeAnswer, setChallengeAnswer] = useState<string | null>(null);
  const [challengeFeedback, setChallengeFeedback] = useState<string | null>(null);

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) || nodes[0] || null;

  const handleSelectNode = (node: VisualDiagramNode) => {
    setSelectedNodeId(node.id);
    if (!inspectedIds.includes(node.id)) {
      setInspectedIds((prev) => [...prev, node.id]);
    }
  };

  const handleChallengeSubmit = (optId: string) => {
    setChallengeAnswer(optId);
    if (challenge && optId === challenge.targetNodeId) {
      setChallengeFeedback('✓ Correct! This node represents the exact functional center identified in the curriculum.');
    } else {
      setChallengeFeedback('Not quite. Review the node descriptions on the diagram and try again.');
    }
  };

  // SVG coordinate transformation
  const svgWidth = 620;
  const svgHeight = 320;
  // With artwork the hotspots live on a centred square picture; otherwise they span the canvas.
  const artSize = svgHeight;
  const artX = (svgWidth - artSize) / 2;
  const toSvgX = (pct: number) => (illustration ? artX + (pct / 100) * artSize : (pct / 100) * (svgWidth - 100) + 50);
  const toSvgY = (pct: number) => (illustration ? (pct / 100) * artSize : (pct / 100) * (svgHeight - 80) + 40);
  const artHref = illustration ? `data:image/svg+xml;utf8,${encodeURIComponent(illustration.svg)}` : '';

  const typeLabels: Record<string, { label: string; badgeBg: string; badgeText: string }> = {
    annotated_diagram: { label: 'Annotated Diagram', badgeBg: 'bg-amber-100', badgeText: 'text-amber-800' },
    process_flow: { label: 'Process Flowchart', badgeBg: 'bg-blue-100', badgeText: 'text-blue-800' },
    concept_map: { label: 'Relational Concept Map', badgeBg: 'bg-purple-100', badgeText: 'text-purple-800' },
    comparison_chart: { label: 'Comparative Chart', badgeBg: 'bg-emerald-100', badgeText: 'text-emerald-800' },
    cycle_diagram: { label: 'Cycle Diagram', badgeBg: 'bg-teal-100', badgeText: 'text-teal-800' },
    cause_and_effect: { label: 'Cause & Effect', badgeBg: 'bg-rose-100', badgeText: 'text-rose-800' },
    classification_tree: { label: 'Classification Tree', badgeBg: 'bg-indigo-100', badgeText: 'text-indigo-800' },
    step_sequence: { label: 'Step Sequence', badgeBg: 'bg-sky-100', badgeText: 'text-sky-800' },
  };

  const typeBadge = typeLabels[visualType] || typeLabels.annotated_diagram;

  return (
    <div className={`bg-white rounded-2xl border border-[#E2D6F8] shadow-sm overflow-hidden ${className}`}>
      {/* Header bar */}
      <div className="bg-[#FAF8FF] px-4 py-3 border-b border-[#E2D6F8] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-[#7041C6]/10 flex items-center justify-center text-[#7041C6]">
            <Eye className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h4 className="font-extrabold text-[#24163D] text-sm">{title}</h4>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${typeBadge.badgeBg} ${typeBadge.badgeText}`}>
                {typeBadge.label}
              </span>
            </div>
            <p className="text-[11px] text-[#64587A]">{description}</p>
          </div>
        </div>

        {/* View mode toggle & Inspection progress badge */}
        <div className="flex items-center gap-2 text-xs">
          {isSafeLocalOrDataImage && !imageError && (
            <div className="flex items-center gap-1 bg-[#F3EEFC] p-0.5 rounded-lg text-[11px] font-bold border border-[#E2D6F8]">
              <button
                type="button"
                onClick={() => setViewMode('illustration')}
                className={`px-2.5 py-1 rounded-md transition-all flex items-center gap-1 ${
                  viewMode === 'illustration'
                    ? 'bg-white text-[#7041C6] shadow-xs'
                    : 'text-[#64587A] hover:text-[#24163D]'
                }`}
              >
                <Sparkles className="w-3 h-3 text-[#7041C6]" /> Illustration Asset
              </button>
              <button
                type="button"
                onClick={() => setViewMode('schematic')}
                className={`px-2.5 py-1 rounded-md transition-all flex items-center gap-1 ${
                  viewMode === 'schematic'
                    ? 'bg-white text-[#7041C6] shadow-xs'
                    : 'text-[#64587A] hover:text-[#24163D]'
                }`}
              >
                <Layers className="w-3 h-3 text-[#7041C6]" /> Concept Diagram
              </button>
            </div>
          )}
          <span className="text-[11px] font-bold text-[#7041C6] bg-purple-50 px-2.5 py-1 rounded-lg border border-purple-200 flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            Inspected {inspectedIds.length} of {nodes.length} hotspots
          </span>
        </div>
      </div>

      {/* Diagram Canvas */}
      <div className="relative bg-gradient-to-b from-[#FDFBFF] to-[#F7F3FC] p-3 flex flex-col items-center">
        {/* Helper instruction */}
        <div className="w-full max-w-xl text-center pb-2">
          <p className="text-[11px] font-semibold text-[#7041C6] flex items-center justify-center gap-1">
            <Info className="w-3 h-3" /> {instructions}
          </p>
        </div>

        {/* Render custom bespoke SVG, real illustration asset, dynamic schematic, or helpful empty state */}
        {safeCustomSvg ? (
          <div className="w-full max-w-2xl bg-white rounded-xl border border-[#E9E0FA] shadow-inner p-3 overflow-hidden flex flex-col items-center gap-2">
            <div
              className="w-full [&_svg]:w-full [&_svg]:h-auto [&_svg]:block"
              role="img"
              aria-label={title}
              dangerouslySetInnerHTML={{ __html: safeCustomSvg }}
            />
            {onGenerateSvg && (
              <button
                type="button"
                disabled={generatingSvg}
                onClick={onGenerateSvg}
                className="px-3 py-1 rounded-lg bg-[#F3EEFC] hover:bg-[#E2D6F8] text-[#5B21B6] text-[11px] font-bold flex items-center gap-1 disabled:opacity-50"
              >
                <Sparkles className="w-3 h-3" /> {generatingSvg ? 'Drawing Diagram...' : 'Redraw Diagram'}
              </button>
            )}
          </div>
        ) : viewMode === 'illustration' && effectiveImageUrl && !imageError ? (
          <div className="w-full max-w-2xl bg-white rounded-xl border border-[#E9E0FA] shadow-inner p-2 overflow-hidden flex flex-col items-center">
            <div className="relative w-full overflow-hidden rounded-lg bg-slate-900/5 group min-h-[220px] flex items-center justify-center">
              <img
                src={effectiveImageUrl}
                alt={title}
                onError={() => setImageError(true)}
                className="w-full h-auto max-h-[340px] object-contain mx-auto rounded-lg"
              />
              {/* Overlay Hotspot Pins */}
              <div className="absolute inset-0 pointer-events-none">
                {nodes.map((node) => {
                  const isSelected = node.id === selectedNodeId;
                  return (
                    <button
                      key={`overlay-${node.id}`}
                      type="button"
                      style={{ left: `${Math.max(12, Math.min(88, node.x))}%`, top: `${Math.max(12, Math.min(88, node.y))}%` }}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectNode(node);
                      }}
                      className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold shadow-md transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-[#7041C6] text-white ring-2 ring-white scale-110'
                          : 'bg-white/95 text-[#24163D] hover:bg-[#FAF8FF] border border-[#E2D6F8]'
                      }`}
                    >
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                      {node.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="w-full flex items-center justify-between pt-2 px-1 text-[11px] text-[#64587A]">
              <span>💡 Click any hotspot on the illustration to inspect its textbook definition below.</span>
              <span className="font-semibold text-emerald-700">✓ Educational Illustration Loaded</span>
            </div>
          </div>
        ) : nodes.length === 0 && !illustration ? (
          <div className="w-full max-w-2xl bg-white rounded-xl border-2 border-dashed border-[#D9C7F7] p-8 flex flex-col items-center justify-center text-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-[#F3EEFC] flex items-center justify-center text-[#7041C6]">
              <Sparkles className="w-6 h-6" />
            </div>
            <div className="space-y-1 max-w-md">
              <p className="text-sm font-extrabold text-[#39245F]">No schematic hotspots returned for this topic yet</p>
              <p className="text-xs text-[#64587A]">Generate a rich, grade-appropriate inline SVG diagram right here for <strong>{title}</strong>.</p>
            </div>
            {onGenerateSvg && (
              <button
                type="button"
                disabled={generatingSvg}
                onClick={onGenerateSvg}
                className="px-4 py-2 rounded-xl bg-[#7041C6] hover:bg-[#5B21B6] text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5" /> {generatingSvg ? 'Drawing Picture...' : 'Generate Illustrated Diagram'}
              </button>
            )}
          </div>
        ) : (
          <div className="w-full max-w-2xl bg-white rounded-xl border border-[#E9E0FA] shadow-inner p-2 overflow-hidden">
            <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="w-full h-auto max-h-[340px] select-none"
            style={{ filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.03))' }}
          >
            <defs>
              {/* Arrow Marker */}
              <marker
                id="arrowhead"
                markerWidth="8"
                markerHeight="6"
                refX="7"
                refY="3"
                orient="auto"
              >
                <polygon points="0 0, 8 3, 0 6" fill="#A855F7" />
              </marker>

              {/* Glowing Pulse Filter */}
              <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="3" result="blur" />
                <feComposite in="SourceGraphic" in2="blur" operator="over" />
              </filter>
            </defs>

            {illustration ? (
              <image href={artHref} x={artX} y={0} width={artSize} height={artSize} preserveAspectRatio="xMidYMid meet" />
            ) : null}

            {/* Background Grid Pattern */}
            <g opacity="0.15" style={{ display: illustration ? 'none' : undefined }}>
              {Array.from({ length: 8 }).map((_, i) => (
                <line
                  key={`v-${i}`}
                  x1={i * 80 + 30}
                  y1="10"
                  x2={i * 80 + 30}
                  y2={svgHeight - 10}
                  stroke="#7041C6"
                  strokeWidth="0.5"
                  strokeDasharray="4 4"
                />
              ))}
              {Array.from({ length: 4 }).map((_, i) => (
                <line
                  key={`h-${i}`}
                  x1="10"
                  y1={i * 80 + 40}
                  x2={svgWidth - 10}
                  y2={i * 80 + 40}
                  stroke="#7041C6"
                  strokeWidth="0.5"
                  strokeDasharray="4 4"
                />
              ))}
            </g>

            {/* Connection Lines & Flow Arrows */}
            {connections.map((conn, idx) => {
              const fromNode = nodes.find((n) => n.id === conn.from);
              const toNode = nodes.find((n) => n.id === conn.to);
              if (!fromNode || !toNode) return null;

              const x1 = toSvgX(fromNode.x);
              const y1 = toSvgY(fromNode.y);
              const x2 = toSvgX(toNode.x);
              const y2 = toSvgY(toNode.y);

              // Calculate midpoint for connection label
              const midX = (x1 + x2) / 2;
              const midY = (y1 + y2) / 2;

              return (
                <g key={`conn-${idx}`}>
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke="#C084FC"
                    strokeWidth="2.5"
                    strokeDasharray={conn.style === 'dashed' ? '5 5' : undefined}
                    markerEnd="url(#arrowhead)"
                  />
                  {conn.label && (
                    <g transform={`translate(${midX}, ${midY - 8})`}>
                      <rect
                        x={-conn.label.length * 3.5 - 6}
                        y="-10"
                        width={conn.label.length * 7 + 12}
                        height="16"
                        rx="4"
                        fill="#FFFFFF"
                        stroke="#E2D6F8"
                        strokeWidth="1"
                      />
                      <text
                        x="0"
                        y="2"
                        textAnchor="middle"
                        fill="#7041C6"
                        fontSize="9"
                        fontWeight="600"
                        fontFamily="system-ui, sans-serif"
                      >
                        {conn.label}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

            {/* Hotspots / Nodes */}
            {nodes.map((node) => {
              const cx = toSvgX(node.x);
              const cy = toSvgY(node.y);
              const isSelected = node.id === selectedNodeId;
              const isInspected = inspectedIds.includes(node.id);
              const themeColor = node.color || '#7041C6';
              const k = illustration ? 0.62 : 1; // smaller markers over artwork

              return (
                <g
                  key={node.id}
                  onClick={() => handleSelectNode(node)}
                  className="cursor-pointer transition-transform hover:scale-105"
                  style={{ transformOrigin: `${cx}px ${cy}px` }}
                >
                  {/* Outer pulse ring for selected node */}
                  {isSelected && (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={26 * k}
                      fill={themeColor}
                      opacity="0.25"
                      className="animate-pulse"
                    />
                  )}

                  {/* Hotspot background halo */}
                  <circle
                    cx={cx}
                    cy={cy}
                    r={(isSelected ? 20 : 18) * k}
                    fill="#FFFFFF"
                    stroke={isSelected ? themeColor : isInspected ? '#10B981' : '#CBD5E1'}
                    strokeWidth={isSelected ? '3.5' : '2'}
                    filter="url(#glow)"
                  />

                  {/* Inner indicator dot */}
                  <circle
                    cx={cx}
                    cy={cy}
                    r={(isSelected ? 10 : 8) * k}
                    fill={isInspected ? '#10B981' : themeColor}
                  />

                  {/* Checkmark or center dot */}
                  {isInspected ? (
                    <path
                      d={`M${cx - 3.5} ${cy} L${cx - 1} ${cy + 2.5} L${cx + 3.5} ${cy - 2.5}`}
                      stroke="#FFFFFF"
                      strokeWidth="1.6"
                      fill="none"
                      strokeLinecap="round"
                    />
                  ) : (
                    <circle cx={cx} cy={cy} r="3" fill="#FFFFFF" />
                  )}

                  {/* Node label box */}
                  <g transform={`translate(${cx}, ${cy + 24 * k + (illustration ? 2 : 0)})`}>
                    <rect
                      x={-node.label.length * 3.8 - 8}
                      y="-8"
                      width={node.label.length * 7.6 + 16}
                      height="18"
                      rx="6"
                      fill={isSelected ? '#24163D' : '#FFFFFF'}
                      stroke={isSelected ? themeColor : '#E2D6F8'}
                      strokeWidth={isSelected ? '1.5' : '1'}
                      filter="drop-shadow(0 1px 2px rgba(0,0,0,0.06))"
                    />
                    <text
                      x="0"
                      y="4"
                      textAnchor="middle"
                      fill={isSelected ? '#FFFFFF' : '#24163D'}
                      fontSize="10"
                      fontWeight={isSelected ? '700' : '600'}
                      fontFamily="system-ui, sans-serif"
                    >
                      {node.label}
                    </text>
                  </g>
                </g>
              );
            })}
          </svg>
        </div>
        )}
      </div>

      {/* Interactive Detail Drawer for Selected Node */}
      {selectedNode && (
        <div className="p-4 bg-purple-50/60 border-t border-[#E2D6F8] space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span
                className="w-3 h-3 rounded-full"
                style={{ backgroundColor: selectedNode.color || '#7041C6' }}
              />
              <h5 className="font-extrabold text-[#24163D] text-sm">
                {selectedNode.label}
              </h5>
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-white text-[#7041C6] border border-purple-200">
                {selectedNode.role}
              </span>
            </div>
            <span className="text-[11px] font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
              Active Inspector Target
            </span>
          </div>

          <p className="text-xs text-[#39245F] leading-relaxed">
            {selectedNode.description}
          </p>

          {/* Quick Hotspot Switcher Buttons */}
          <div className="pt-2 flex flex-wrap items-center gap-1.5 border-t border-purple-100">
            <span className="text-[10px] font-bold text-[#64587A] mr-1">Switch Hotspot:</span>
            {nodes.map((n) => (
              <button
                key={n.id}
                onClick={() => handleSelectNode(n)}
                className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition-all ${
                  n.id === selectedNode.id
                    ? 'bg-[#7041C6] text-white shadow-sm'
                    : 'bg-white border border-[#E2D6F8] text-[#39245F] hover:bg-purple-100'
                }`}
              >
                {n.label} {inspectedIds.includes(n.id) ? '✓' : ''}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Interactive Challenge / Verification Task */}
      {challenge && challenge.options?.length > 0 && (
        <div className="p-4 bg-white border-t border-[#E2D6F8] space-y-2">
          <div className="flex items-center gap-1.5 font-bold text-[#7041C6] text-xs">
            <Sparkles className="w-3.5 h-3.5 text-amber-500" /> Diagram Verification Challenge:
          </div>
          <p className="text-xs font-semibold text-[#24163D]">{challenge.prompt}</p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            {challenge.options.map((opt) => {
              const isPicked = challengeAnswer === opt.id;
              const isCorrectTarget = opt.id === challenge.targetNodeId;
              return (
                <button
                  key={opt.id}
                  onClick={() => handleChallengeSubmit(opt.id)}
                  className={`p-2.5 rounded-xl text-xs font-medium text-left border transition-all ${
                    isPicked
                      ? isCorrectTarget
                        ? 'bg-emerald-50 border-emerald-500 text-emerald-900 font-bold'
                        : 'bg-rose-50 border-rose-400 text-rose-900'
                      : 'bg-[#FAF8FF] border-[#E2D6F8] text-[#39245F] hover:bg-purple-50'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {challengeFeedback && (
            <p
              className={`text-xs font-semibold pt-1 ${
                challengeFeedback.startsWith('✓') ? 'text-emerald-700' : 'text-amber-700'
              }`}
            >
              {challengeFeedback}
            </p>
          )}
        </div>
      )}

      {/* Inspection Tasks Checklist */}
      {inspectionTasks.length > 0 && (
        <div className="px-4 py-2.5 bg-[#FAF8FF] border-t border-[#E2D6F8] text-[11px] text-[#64587A] flex flex-wrap gap-x-4 gap-y-1">
          <span className="font-bold text-[#39245F]">Learning Objectives:</span>
          {inspectionTasks.map((task, ti) => (
            <span key={ti} className="flex items-center gap-1">
              • {task}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};
