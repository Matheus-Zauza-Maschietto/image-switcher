import { useState, useEffect, useMemo } from 'react';
import { Download, FolderArchive, Layers, Sliders, RefreshCcw } from 'lucide-react';
import JSZip from 'jszip';

import UploadZone from './components/UploadZone';
import ColorMapper from './components/ColorMapper';
import CombinationGallery from './components/CombinationGallery';
import { extractColorsFromSvg, replaceColorsInSvg } from './utils/svgColorParser';
import { convertSvgToRaster } from './utils/imageConverter';

interface SvgVariation {
  id: string;
  filename: string;
  svgContent: string;
  colorMap: Record<string, string>;
}

export default function App() {
  // SVG upload states
  const [svgContent, setSvgContent] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);

  // Colors states
  const [detectedColors, setDetectedColors] = useState<string[]>([]);
  const [replacementMap, setReplacementMap] = useState<Record<string, string[]>>({});

  // Export options
  const [exportPrefix, setExportPrefix] = useState<string>('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Zipping states
  const [isZipping, setIsZipping] = useState(false);
  const [zipProgress, setZipProgress] = useState(0);

  // Handle new SVG loaded
  const handleSvgLoaded = (content: string, name: string) => {
    setSvgContent(content);
    
    setFileName(name);

    // Extract colors
    const colors = extractColorsFromSvg(content);
    setDetectedColors(colors);

    // Initialize map
    const initialMap: Record<string, string[]> = {};
    colors.forEach(col => {
      initialMap[col] = [col];
    });
    setReplacementMap(initialMap);
  };

  // Clear current SVG
  const handleClear = () => {
    setSvgContent(null);
    setFileName(null);
    setDetectedColors([]);
    setReplacementMap({});
    setExportPrefix('');
    setSelectedIds(new Set());
  };

  // Generate Cartesian Product of options
  const { variations, totalCombinations } = useMemo(() => {
    if (!svgContent || detectedColors.length === 0) {
      return { variations: [], totalCombinations: 0 };
    }

    // Collect arrays of choices
    const choices = detectedColors.map(color => replacementMap[color] || [color]);

    // Compute Cartesian product
    // Helper to calculate product
    const getCartesian = (arrays: string[][]): string[][] => {
      return arrays.reduce<string[][]>(
        (acc, val) => acc.flatMap(d => val.map(e => [...d, e])),
        [[]]
      );
    };

    const combinations = getCartesian(choices);

    // Filter out combinations that have duplicate colors (meaning two original colors map to the same replacement color)
    const validCombinations = combinations.filter(
      combo => new Set(combo).size === combo.length
    );

    const totalCount = validCombinations.length;

    // Limit combinations to 500 for safety
    const maxCombinations = Math.min(totalCount, 500);
    const limitedCombos = validCombinations.slice(0, maxCombinations);

    const generatedVariations = limitedCombos.map((combo, index) => {
      // Build replacement map for this variation
      const currentMap: Record<string, string> = {};
      detectedColors.forEach((color, idx) => {
        currentMap[color] = combo[idx];
      });

      // Replace colors in the SVG content
      const modifiedSvg = replaceColorsInSvg(svgContent, currentMap);
      const colorsName = combo
        .map(color => color.replace(/^#/, '').toLowerCase())
        .join('_');
      const variationName = `${exportPrefix ? `${exportPrefix}_` : ''}${colorsName}.svg`;

      return {
        id: `var-${index}`,
        filename: variationName,
        svgContent: modifiedSvg,
        colorMap: currentMap,
      };
    });

    return {
      variations: generatedVariations,
      totalCombinations: totalCount,
    };
  }, [svgContent, detectedColors, replacementMap, exportPrefix]);

  // Sync selectedIds with variations when variations count changes
  useEffect(() => {
    const ids = new Set(variations.map(v => v.id));
    setSelectedIds(ids);
  }, [variations]);

  // Toggle selection for an item
  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  // Toggle select/deselect all
  const toggleSelectAll = () => {
    if (selectedIds.size === variations.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(variations.map(v => v.id)));
    }
  };

  // Download a single SVG file directly
  const handleIndividualDownload = (variation: SvgVariation) => {
    const blob = new Blob([variation.svgContent], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = variation.filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Download selected variations in a ZIP file containing svgs, pngs, and jpgs folders
  const handleZipExport = async () => {
    if (selectedIds.size === 0) return;

    setIsZipping(true);
    setZipProgress(0);

    try {
      const zip = new JSZip();

      // Create directories inside the zip file
      const svgsFolder = zip.folder("SVGs")!;
      const pngsFolder = zip.folder("PNGs")!;
      const jpgsFolder = zip.folder("JPGs")!;

      const selectedItems = variations.filter(v => selectedIds.has(v.id));
      const totalItems = selectedItems.length;

      for (let i = 0; i < totalItems; i++) {
        const item = selectedItems[i];

        // 1. Store the original SVG
        svgsFolder.file(item.filename, item.svgContent);

        // 2. Convert SVG content to raster PNG & JPEG and save in respective folders
        const raster = await convertSvgToRaster(item.svgContent);
        if (raster) {
          const pngName = item.filename.replace(/\.svg$/i, '.png');
          pngsFolder.file(pngName, raster.pngBlob);

          const jpgName = item.filename.replace(/\.svg$/i, '.jpg');
          jpgsFolder.file(jpgName, raster.jpgBlob);
        }

        // Conversion progress takes the first 50% of the overall progress
        setZipProgress(Math.round(((i + 1) / totalItems) * 50));
      }

      // 3. Compress ZIP package (remaining 50% of the progress)
      const zipBlob = await zip.generateAsync({ type: 'blob' }, (metadata) => {
        setZipProgress(50 + Math.round(metadata.percent / 2));
      });

      const url = URL.createObjectURL(zipBlob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${exportPrefix || 'brandexport'}-variacoes.zip`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Failed to create ZIP package:', err);
    } finally {
      setIsZipping(false);
      setZipProgress(0);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-screen">
      {/* Header Banner */}
      <header className="border-b border-white/5 bg-slate-950/40 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3" aria-label="BrandExport"><img src="/brand-icon.svg" alt="" className="h-10 w-10" /><span className="brand-wordmark">brand <span>Export.</span></span></div>
          
          <span className="header-caption">Sua identidade, pronta para entregar.</span>
        </div>
      </header>

      {/* Main Content Space */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col">
        {!svgContent ? (
          <div className="workspace-start">
            <div className="workspace-heading">
              <div>
                <span className="section-kicker">NOVA EXPORTAÇÃO</span>
                <h2>Vamos preparar sua marca<span>.</span></h2>
                <p>Envie seu SVG, escolha as cores e exporte suas variações em poucos cliques.</p>
              </div>
              <div className="workspace-formats"><span>ARQUIVOS GERADOS</span><div><b>SVG</b><b>JPEG</b><b>PNG</b></div></div>
            </div>
            <div className="workspace-grid">
              <section className="upload-panel" aria-labelledby="upload-heading">
                <div className="workspace-panel-heading"><div><span className="section-kicker">ETAPA 01</span><h3 id="upload-heading">Envie seu SVG</h3><p>Comece com a logo ou outro elemento da sua identidade visual.</p></div></div>
                <UploadZone onSvgLoaded={handleSvgLoaded} svgContent={svgContent} fileName={fileName} onClear={handleClear} />
              </section>
              <aside className="workspace-guide" aria-label="Como funciona">
                <h3>Como funciona</h3>
                <div className="guide-step"><span>01</span><div><strong>Envie seu arquivo</strong><p>Selecione ou arraste um SVG.</p></div></div>
                <div className="guide-step"><span>02</span><div><strong>Defina as cores</strong><p>Escolha as alternativas para sua paleta.</p></div></div>
                <div className="guide-step"><span>03</span><div><strong>Exporte suas variações</strong><p>Baixe tudo em um ZIP organizado por formato.</p></div></div>
              </aside>
            </div>
          </div>
        ) : (
          // Application recoloing view (Split Pane)
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left Controls Column (40% width on desktop) */}
            <div className="lg:col-span-5 space-y-6">
              {/* File summary */}
              <div className="space-y-4">
                <h2 className="text-xs font-bold tracking-wider text-slate-500 uppercase flex items-center gap-2">
                  <Sliders className="h-4 w-4" />
                  Configurações
                </h2>
                <UploadZone
                  onSvgLoaded={handleSvgLoaded}
                  svgContent={svgContent}
                  fileName={fileName}
                  onClear={handleClear}
                />
              </div>

              {/* Color Swapper lists */}
              <ColorMapper
                detectedColors={detectedColors}
                replacementMap={replacementMap}
                setReplacementMap={setReplacementMap}
                totalCombinations={totalCombinations}
              />

              {/* Export Panel Options */}
              <div className="glass-panel p-5 bg-gradient-to-b from-slate-900/40 to-slate-950/40 border-white/5 space-y-5">
                <h3 className="text-sm font-semibold text-slate-200 font-display flex items-center gap-2">
                  <FolderArchive className="h-4.5 w-4.5 text-violet-400" />
                  Exportação em lote
                </h3>

                <div className="space-y-3">
                  <div>
                    <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">
                      Prefixo
                    </label>
                    <input
                      type="text"
                      value={exportPrefix}
                      onChange={(e) => setExportPrefix(e.target.value.replace(/[^a-zA-Z0-9_-]/g, ''))}
                      placeholder="ex.: icone"
                      className="w-full bg-slate-950 border border-slate-800 focus:border-violet-500/50 rounded-xl px-3 py-2 text-sm text-slate-200 focus:outline-none focus:ring-1 focus:ring-violet-500 transition-all font-mono"
                    />
                    <span className="text-[10px] text-slate-500 mt-1 block">
                      Os arquivos serão baixados como{' '}
                      <code className="text-slate-400">
                        {exportPrefix ? `${exportPrefix}_` : ''}000000_ffffff.svg
                      </code>
                    </span>
                  </div>
                </div>

                {isZipping ? (
                  <div className="space-y-2">
                    <div className="flex justify-between text-xs font-semibold">
                      <span className="text-violet-400 flex items-center gap-2 animate-pulse">
                        <RefreshCcw className="h-3.5 w-3.5 animate-spin" />
                        Gerando arquivo ZIP...
                      </span>
                      <span className="text-slate-300 font-mono">{zipProgress}%</span>
                    </div>
                    <div className="w-full bg-slate-950 rounded-full h-1.5 overflow-hidden border border-slate-900">
                      <div
                        className="bg-gradient-to-r from-violet-500 to-lime-300 h-1.5 rounded-full transition-all duration-200"
                        style={{ width: `${zipProgress}%` }}
                      />
                    </div>
                  </div>
                ) : (
                  <button
                    onClick={handleZipExport}
                    disabled={selectedIds.size === 0}
                    className="export-action w-full py-3 px-4 rounded-xl font-bold text-sm transition-all flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Download className="h-4.5 w-4.5" />
                    Exportar {selectedIds.size} selecionados em ZIP
                  </button>
                )}
              </div>
            </div>

            {/* Right Variations Column (60% width on desktop) */}
            <div className="lg:col-span-7 space-y-4">
              <h2 className="text-xs font-bold tracking-wider text-slate-500 uppercase flex items-center gap-2">
                <Layers className="h-4 w-4" />
                Combinações geradas ({variations.length})
              </h2>

              <CombinationGallery
                variations={variations}
                selectedIds={selectedIds}
                toggleSelect={toggleSelect}
                toggleSelectAll={toggleSelectAll}
                onIndividualDownload={handleIndividualDownload}
              />
            </div>
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="py-6 border-t border-white/5 text-center text-xs text-slate-500 bg-slate-950/20">
        <p className="flex items-center justify-center gap-1">
          BrandExport · Menos operacional. Mais criatividade.
        </p>
      </footer>
    </div>
  );
}
