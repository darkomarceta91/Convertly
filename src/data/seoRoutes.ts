import {
  ArchiveSubTool,
  ImageOutputFormat,
  PdfSubTool,
  RouteId,
} from '../types/conversion';

export interface SeoFaqItem {
  question: string;
  answer: string;
}

export interface ConversionLandingSpec {
  slug: string; // e.g., '/jpg-to-webp'
  category: 'images' | 'pdf' | 'archives';
  label: string; // concise link label e.g., 'JPG to WEBP'
  fromLabel: string;
  toLabel: string;
  title: string; // 30-60 chars target
  description: string; // 120-160 chars target
  h1: string;
  intro: string;
  highlights: string[];
  processingNote: string;
  faq: SeoFaqItem[];
  relatedSlugs: string[];
  // Exact engine launch configuration
  imageTargetFormat?: ImageOutputFormat;
  pdfSubTool?: PdfSubTool;
  pdfImageFormat?: 'jpeg' | 'png' | 'webp';
  archiveSubTool?: ArchiveSubTool;
}

export interface StaticRouteSeo {
  route: RouteId;
  path: string;
  title: string;
  description: string;
  indexable: boolean;
  breadcrumbLabel: string;
  aliases?: string[];
}

export const STATIC_ROUTES: StaticRouteSeo[] = [
  {
    route: 'home',
    path: '/',
    title: 'CONVERTLY — Private Browser File Converter',
    description:
      'Convert images, PDFs, and ZIP archives directly in your browser. Fast, private, zero uploads, and no sign-up required with CONVERTLY.',
    indexable: true,
    breadcrumbLabel: 'Home',
  },
  {
    route: 'images',
    path: '/images',
    title: 'Image Converter — JPG, PNG, WEBP & More | CONVERTLY',
    description:
      'Convert JPG, PNG, WEBP, AVIF, HEIC, BMP, TIFF, ICO, GIF, and PDF images locally in your browser with quality presets and before/after comparison.',
    indexable: true,
    breadcrumbLabel: 'Image Converter',
  },
  {
    route: 'pdf',
    path: '/pdf',
    title: 'PDF Tools — Convert, Merge & Split Locally | CONVERTLY',
    description:
      'Export PDF pages to JPG, PNG, or WEBP, build PDFs from images, merge, split, organize, and optimize PDF files privately in your browser.',
    indexable: true,
    breadcrumbLabel: 'PDF Tools',
  },
  {
    route: 'archives',
    path: '/archives',
    title: 'ZIP Archive Tools — Create & Extract | CONVERTLY',
    description:
      'Bundle files into compressed ZIP archives or inspect and extract ZIP contents locally in your browser with zero server uploads.',
    indexable: true,
    breadcrumbLabel: 'Archive Tools',
  },
  {
    route: 'inspector',
    path: '/inspector',
    aliases: ['/inspect', '/file-inspector'],
    title: 'File Inspector — Analyze Any File Locally | CONVERTLY',
    description:
      'Inspect file signatures, real MIME types, EXIF metadata, PDF properties, media streams, document structure, ZIP contents, and SHA-256 hashes privately in your browser.',
    indexable: true,
    breadcrumbLabel: 'File Inspector',
  },
  {
    route: 'privacy',
    path: '/privacy-policy',
    aliases: ['/privacy'],
    title: 'Privacy Policy & Local Processing | CONVERTLY',
    description:
      'Learn how CONVERTLY processes images, PDFs, and ZIP archives locally in your browser with no accounts, tracking, or file uploads.',
    indexable: true,
    breadcrumbLabel: 'Privacy Policy',
  },
  {
    route: 'terms',
    path: '/terms-of-service',
    aliases: ['/terms'],
    title: 'Terms of Service | CONVERTLY',
    description:
      'Read the terms governing use of CONVERTLY browser-based file conversion tools, file ownership, service limits, and availability.',
    indexable: true,
    breadcrumbLabel: 'Terms of Service',
  },
  {
    route: 'documents',
    path: '/documents',
    title: 'Document Converter — DOCX, TXT, HTML, RTF & PDF | CONVERTLY',
    description:
      'Convert DOCX, TXT, HTML, RTF, and PDF documents directly in your browser. Free, private, zero uploads, and no sign-up required.',
    indexable: true,
    breadcrumbLabel: 'Document Converter',
  },
  {
    route: 'audio',
    path: '/audio',
    title: 'Audio Converter — MP3, WAV, OGG, FLAC & M4A | CONVERTLY',
    description:
      'Transcode MP3, WAV, OGG, FLAC, M4A, and AAC audio files locally in your browser via FFmpeg.wasm with bitrate and sample rate controls.',
    indexable: true,
    breadcrumbLabel: 'Audio Converter',
  },
  {
    route: 'video',
    path: '/video',
    title: 'Video Converter — MP4, WEBM, MOV, MKV & GIF | CONVERTLY',
    description:
      'Convert MP4, WEBM, MOV, MKV, and AVI videos locally in your browser using FFmpeg.wasm. Adjust resolution, quality, FPS, audio, or export GIFs.',
    indexable: true,
    breadcrumbLabel: 'Video Converter',
  },
  {
    route: 'history',
    path: '/history',
    title: 'Conversion History | CONVERTLY',
    description:
      'View and repeat recent conversion settings stored locally in your browser. Actual files are never stored.',
    indexable: false,
    breadcrumbLabel: 'Conversion History',
  },
  {
    route: 'settings',
    path: '/settings',
    title: 'Settings & Defaults | CONVERTLY',
    description:
      'Configure default output formats, quality levels, filename behavior, and local history limits in CONVERTLY.',
    indexable: false,
    breadcrumbLabel: 'Settings',
  },
  {
    route: 'not-found',
    path: '/404',
    title: 'Page Not Found | CONVERTLY',
    description:
      'The requested page does not exist on CONVERTLY. Return home or choose a supported image, PDF, or ZIP converter.',
    indexable: false,
    breadcrumbLabel: 'Not Found',
  },
];

export const CONVERSION_PAGES: ConversionLandingSpec[] = [
  // ── IMAGE CONVERSIONS ────────────────────────────────────────────────────────
  {
    slug: '/jpg-to-webp',
    category: 'images',
    label: 'JPG to WEBP',
    fromLabel: 'JPG',
    toLabel: 'WEBP',
    title: 'JPG to WEBP Converter — Smaller Web Images | CONVERTLY',
    description:
      'Convert JPG photos to modern WEBP format locally in your browser. Tune quality, compare before and after, and download instantly without uploads.',
    h1: 'JPG to WEBP Converter',
    intro:
      'Re-encode JPEG photographs into lighter WEBP files for faster page loads and smaller email attachments, with real-time quality controls and side-by-side comparison.',
    highlights: [
      'Typical savings of 25–35% over comparable JPG quality settings',
      'Adjust quality directly or pick the Website (82%) or Smallest File (58%) preset',
      'Batch convert multiple JPGs at once and export them in a single ZIP',
    ],
    processingNote:
      'Conversion runs locally inside your browser using HTML5 Canvas and WebP encoding. Your photos are never uploaded to a server.',
    faq: [
      {
        question: 'Does converting JPG to WEBP lower visual quality?',
        answer:
          'WEBP uses lossy compression by default at 82% quality. Use the Before / After slider after converting to verify sharpness before downloading.',
      },
      {
        question: 'Can older apps open WEBP files?',
        answer:
          'All modern browsers and current operating systems open WEBP natively. If you need compatibility with legacy editors, keep the original JPG or export to PNG.',
      },
    ],
    relatedSlugs: ['/png-to-webp', '/webp-to-jpg', '/jpg-to-png', '/jpg-to-pdf'],
    imageTargetFormat: 'webp',
  },
  {
    slug: '/jpg-to-png',
    category: 'images',
    label: 'JPG to PNG',
    fromLabel: 'JPG',
    toLabel: 'PNG',
    title: 'JPG to PNG Converter — Lossless Images | CONVERTLY',
    description:
      'Convert JPG images to lossless PNG files privately in your browser. Prevent extra generation loss and keep crisp detail with zero file uploads.',
    h1: 'JPG to PNG Converter',
    intro:
      'Save JPEG images into lossless PNG containers when you plan to edit, annotate, or archive them without introducing additional JPEG compression artifacts.',
    highlights: [
      'Lossless PNG output prevents further quality degradation on future saves',
      'Preserves full pixel dimensions unless you choose to resize',
      'Inspect exact byte changes immediately after conversion',
    ],
    processingNote:
      'Encoded locally in your browser without uploading your images. PNG files are normally larger than JPGs because pixel data is stored losslessly.',
    faq: [
      {
        question: 'Why is the converted PNG larger than my JPG?',
        answer:
          'JPG discards subtle visual detail to stay small, whereas PNG compresses every pixel losslessly. Converting JPG to PNG preserves current pixels without adding new artifacts.',
      },
      {
        question: 'Will converting JPG to PNG add transparency?',
        answer:
          'No. JPG does not store an alpha channel, so the resulting PNG stays opaque even though PNG supports transparency.',
      },
    ],
    relatedSlugs: ['/png-to-jpg', '/jpg-to-webp', '/jpg-to-pdf', '/webp-to-png'],
    imageTargetFormat: 'png',
  },
  {
    slug: '/jpg-to-pdf',
    category: 'images',
    label: 'JPG to PDF',
    fromLabel: 'JPG',
    toLabel: 'PDF',
    title: 'JPG to PDF Converter — Single & Multi-Page | CONVERTLY',
    description:
      'Turn JPG images into clean, shareable PDF documents directly in your browser. Combine multiple photos into one file with zero server uploads.',
    h1: 'JPG to PDF Converter',
    intro:
      'Wrap individual JPG images into a matching single-page PDF document right here, or switch to Images to PDF to combine several pages with custom margins and A4/Letter sizing.',
    highlights: [
      'Creates a clean PDF sized exactly to your image dimensions',
      'Supports batch conversion — each JPG produces its own PDF or downloads as a ZIP',
      'Processes everything on your device with no upload wait time',
    ],
    processingNote:
      'Generated locally using pdf-lib inside your browser. No document contents or filenames leave your computer.',
    faq: [
      {
        question: 'How do I combine multiple JPGs into one single PDF?',
        answer:
          'Open the Images to PDF tool to arrange multiple images in order, choose A4, Letter, or original sizing, and export one multi-page document.',
      },
      {
        question: 'Are JPG images re-compressed inside the PDF?',
        answer:
          'When exporting via the Image Converter, images are embedded directly onto a page matching their exact pixel dimensions to preserve clarity.',
      },
    ],
    relatedSlugs: ['/images-to-pdf', '/jpg-to-png', '/pdf-to-jpg', '/merge-pdf'],
    imageTargetFormat: 'pdf',
  },
  {
    slug: '/png-to-jpg',
    category: 'images',
    label: 'PNG to JPG',
    fromLabel: 'PNG',
    toLabel: 'JPG',
    title: 'PNG to JPG Converter — Compact Photo Format | CONVERTLY',
    description:
      'Convert large PNG screenshots or photos to compact JPG files in your browser. Control compression quality, inspect savings, and keep files private.',
    h1: 'PNG to JPG Converter',
    intro:
      'Shrink heavy PNG photographs and screenshots into widely compatible JPG files with customizable compression and an instant Email preset capped at 1 MB.',
    highlights: [
      'Transparent pixels are composited cleanly onto a solid white background',
      'Real percentage savings displayed in the Conversion Inspector',
      'Works completely offline once loaded, with batch ZIP downloads',
    ],
    processingNote:
      'Processed entirely in your browser via HTML5 Canvas. Because JPG does not support transparency, alpha areas are flattened onto white.',
    faq: [
      {
        question: 'What happens to transparent backgrounds in a PNG?',
        answer:
          'JPG cannot store transparency. CONVERTLY fills transparent areas with solid white before encoding so dark graphics remain readable.',
      },
      {
        question: 'Should I use PNG to JPG for logos or sharp text?',
        answer:
          'For crisp UI graphics, icons, or logos with transparent backgrounds, WEBP or PNG usually keeps cleaner edges than JPG.',
      },
    ],
    relatedSlugs: ['/png-to-webp', '/jpg-to-png', '/webp-to-jpg', '/jpg-to-webp'],
    imageTargetFormat: 'jpeg',
  },
  {
    slug: '/png-to-webp',
    category: 'images',
    label: 'PNG to WEBP',
    fromLabel: 'PNG',
    toLabel: 'WEBP',
    title: 'PNG to WEBP Converter — Keep Transparency | CONVERTLY',
    description:
      'Convert PNG images to lightweight WEBP while preserving alpha transparency. Fast, local browser conversion with real-time size comparison.',
    h1: 'PNG to WEBP Converter',
    intro:
      'Replace oversized PNG assets with compact WEBP images that keep smooth 8-bit transparency intact — ideal for product shots, UI assets, and landing pages.',
    highlights: [
      'Preserves full alpha transparency channels',
      'Dramatically reduces file weight compared to lossless PNG files',
      'Compare original PNG vs. WEBP side-by-side with the interactive slider',
    ],
    processingNote:
      'Converted locally in your browser with zero server storage. Both transparent and opaque PNGs are handled accurately.',
    faq: [
      {
        question: 'Does WEBP keep my PNG transparency?',
        answer:
          'Yes. CONVERTLY preserves the alpha channel when encoding PNG to WEBP so transparent edges stay crisp.',
      },
      {
        question: 'What quality setting works best for web graphics?',
        answer:
          'The default Website preset uses 82% quality, which balances sharp edges and small downloads. Raise quality to 96% in Advanced settings for fine illustrations.',
      },
    ],
    relatedSlugs: ['/jpg-to-webp', '/png-to-jpg', '/webp-to-png', '/image-to-ico'],
    imageTargetFormat: 'webp',
  },
  {
    slug: '/webp-to-jpg',
    category: 'images',
    label: 'WEBP to JPG',
    fromLabel: 'WEBP',
    toLabel: 'JPG',
    title: 'WEBP to JPG Converter — Universal Photos | CONVERTLY',
    description:
      'Convert WEBP images to universal JPG format instantly in your browser. Open converted files in any app or email client with complete privacy.',
    h1: 'WEBP to JPG Converter',
    intro:
      'Turn downloaded WEBP images into standard JPG files that open smoothly in legacy photo editors, office documents, upload forms, and email clients.',
    highlights: [
      'Universal compatibility across Windows, macOS, mobile, and print tools',
      'Flattens any transparent areas cleanly onto white',
      'Fast local processing with batch conversion and ZIP export',
    ],
    processingNote:
      'Decoded and re-encoded directly in your browser. No files are transferred to remote servers.',
    faq: [
      {
        question: 'Does WEBP to JPG work with transparent WEBP stickers?',
        answer:
          'Yes, though JPG does not support transparency, so transparent pixels become white. Use WEBP to PNG if you need to keep the clear background.',
      },
      {
        question: 'Are animated WEBP files fully converted?',
        answer:
          'Browser Canvas decoding exports the primary frame of an image. Static WEBP images convert with full fidelity.',
      },
    ],
    relatedSlugs: ['/webp-to-png', '/jpg-to-webp', '/png-to-jpg', '/jpg-to-pdf'],
    imageTargetFormat: 'jpeg',
  },
  {
    slug: '/webp-to-png',
    category: 'images',
    label: 'WEBP to PNG',
    fromLabel: 'WEBP',
    toLabel: 'PNG',
    title: 'WEBP to PNG Converter — Lossless & Alpha | CONVERTLY',
    description:
      'Convert WEBP files to lossless PNG images while keeping transparency intact. Runs completely in your browser with no accounts or uploads.',
    h1: 'WEBP to PNG Converter',
    intro:
      'Export WEBP images into universally editable PNG files when your design software, CMS, or document workflow requires PNG with full alpha transparency.',
    highlights: [
      'Preserves transparency without background flattening',
      'Lossless PNG encoding avoids compounding compression artifacts',
      'Batch convert multiple WEBP images and download together as a ZIP',
    ],
    processingNote:
      'Executed locally inside your browser. Original files stay strictly on your device.',
    faq: [
      {
        question: 'Why convert WEBP to PNG instead of JPG?',
        answer:
          'Choose PNG when the image contains transparent areas, sharp text, or UI icons, or when you plan to edit and re-save it multiple times.',
      },
      {
        question: 'Will my PNG file be bigger than the original WEBP?',
        answer:
          'Usually yes, because PNG is lossless while WEBP uses more aggressive compression.',
      },
    ],
    relatedSlugs: ['/webp-to-jpg', '/png-to-webp', '/jpg-to-png', '/image-to-ico'],
    imageTargetFormat: 'png',
  },
  {
    slug: '/tiff-to-png',
    category: 'images',
    label: 'TIFF to PNG',
    fromLabel: 'TIFF',
    toLabel: 'PNG',
    title: 'TIFF to PNG Converter — Lossless Web Export | CONVERTLY',
    description:
      'Decode TIFF scans and archival images to lossless PNG directly in your browser using UTIF. Zero server uploads and transparency preserved.',
    h1: 'TIFF to PNG Converter',
    intro:
      'Convert bulky TIFF scans, print proofs, and archival images into browser-friendly lossless PNG files without sending high-resolution assets over the network.',
    highlights: [
      'Real client-side TIFF decoding powered by UTIF (including magic-byte detection)',
      'Preserves lossless detail and transparency for editing or sharing',
      'Multi-page TIFF files clearly notify you that the first frame is exported',
    ],
    processingNote:
      'Decoded and encoded entirely in your browser memory, making it ideal for confidential scans and print layouts.',
    faq: [
      {
        question: 'Can this convert multi-page TIFF documents?',
        answer:
          'In the browser, CONVERTLY extracts and converts the first page/frame of a multi-page TIFF and displays a note whenever extra frames are present.',
      },
      {
        question: 'Is PNG lossless like TIFF?',
        answer:
          'Yes. PNG stores raster pixels losslessly with smaller web-friendly file sizes than uncompressed TIFF.',
      },
    ],
    relatedSlugs: ['/heic-to-jpg', '/bmp-to-png', '/png-to-webp', '/png-to-jpg'],
    imageTargetFormat: 'png',
  },
  {
    slug: '/heic-to-jpg',
    category: 'images',
    label: 'HEIC to JPG',
    fromLabel: 'HEIC',
    toLabel: 'JPG',
    title: 'HEIC to JPG Converter — Convert iPhone Photos Locally | CONVERTLY',
    description:
      'Convert HEIC and HEIF photos from iPhone or iPad to universal JPG directly in your browser. Zero uploads, private decoding powered by libheif.',
    h1: 'HEIC to JPG Converter',
    intro:
      'Turn Apple HEIC and HEIF images into universally compatible JPG photos without uploading personal pictures to a remote server.',
    highlights: [
      'Real client-side HEIC/HEIF decoding powered by libheif (with native Safari fast path)',
      'Supports modern iPhone photos, batch conversion, resizing, and quality sliders',
      '100% private — your photos never leave your device memory',
    ],
    processingNote:
      'Decoded and re-encoded entirely inside your browser. Native HEIC decoding is used when supported; otherwise the local libheif decoder runs automatically.',
    faq: [
      {
        question: 'Does HEIC to JPG work in Chrome, Firefox, and Edge?',
        answer:
          'Yes. CONVERTLY automatically loads a local libheif decoder whenever your browser does not natively decode HEIC/HEIF images.',
      },
      {
        question: 'Are my iPhone photos uploaded to any server?',
        answer:
          'No. All HEIC decoding and JPG conversion happen locally inside your browser tab.',
      },
    ],
    relatedSlugs: ['/heic-to-png', '/webp-to-jpg', '/jpg-to-png', '/images-to-pdf'],
    imageTargetFormat: 'jpeg',
  },
  {
    slug: '/heic-to-png',
    category: 'images',
    label: 'HEIC to PNG',
    fromLabel: 'HEIC',
    toLabel: 'PNG',
    title: 'HEIC to PNG Converter — Lossless Browser Export | CONVERTLY',
    description:
      'Convert HEIC and HEIF photos to lossless PNG directly in your browser. Fast, private, zero uploads, and ready for editing.',
    h1: 'HEIC to PNG Converter',
    intro:
      'Export HEIC and HEIF images to lossless PNG files inside your browser so they open reliably in any editor, browser, or workflow.',
    highlights: [
      'Zero additional JPEG compression artifacts after decoding HEIC',
      'Works across Chrome, Firefox, Edge, Safari, and mobile browsers',
      'Batch convert multiple photos with instant local preview',
    ],
    processingNote:
      'Processed strictly in browser memory with no remote uploads or account required.',
    faq: [
      {
        question: 'Should I pick JPG or PNG when converting HEIC?',
        answer:
          'Choose JPG for smaller photo files with broad compatibility, or PNG for lossless editing and archival exports.',
      },
      {
        question: 'Does it support .heif and .hif files as well?',
        answer:
          'Yes. .heic, .heif, and .hif files are detected automatically by both file extension and container signature.',
      },
    ],
    relatedSlugs: ['/heic-to-jpg', '/png-to-webp', '/tiff-to-png', '/images-to-pdf'],
    imageTargetFormat: 'png',
  },
  {
    slug: '/bmp-to-png',
    category: 'images',
    label: 'BMP to PNG',
    fromLabel: 'BMP',
    toLabel: 'PNG',
    title: 'BMP to PNG Converter — Shrink Bitmaps Losslessly | CONVERTLY',
    description:
      'Convert uncompressed BMP bitmaps to compact, lossless PNG files in your browser. Preserve every pixel while cutting file size drastically.',
    h1: 'BMP to PNG Converter',
    intro:
      'Replace legacy uncompressed BMP bitmap files with modern lossless PNGs that keep identical pixel fidelity at a fraction of the storage size.',
    highlights: [
      'Exact lossless pixel preservation with far smaller output files',
      'Works instantly for screenshots, CAD exports, and Windows bitmaps',
      'Runs locally with no upload limit queue or registration',
    ],
    processingNote:
      'Processed inside your browser without uploading bitmaps to a remote server.',
    faq: [
      {
        question: 'Will BMP to PNG reduce image quality?',
        answer:
          'No. Both BMP and PNG store pixel colors losslessly — PNG simply applies efficient lossless compression.',
      },
      {
        question: 'How much smaller will the PNG be?',
        answer:
          'Depending on image complexity, PNG files are commonly 60% to 90% smaller than uncompressed BMP files.',
      },
    ],
    relatedSlugs: ['/tiff-to-png', '/png-to-webp', '/png-to-jpg', '/jpg-to-png'],
    imageTargetFormat: 'png',
  },
  {
    slug: '/image-to-ico',
    category: 'images',
    label: 'Image to ICO',
    fromLabel: 'IMG',
    toLabel: 'ICO',
    title: 'Image to ICO Converter — Favicon & App Icons | CONVERTLY',
    description:
      'Convert PNG, JPG, or WEBP images into crisp Windows ICO icons and website favicons (32×32 to 256×256) locally in your browser.',
    h1: 'Image to ICO Converter',
    intro:
      'Generate clean, transparency-preserving `.ico` favicon and desktop shortcut icons from any PNG, JPG, WEBP, BMP, or TIFF image in seconds.',
    highlights: [
      'Choose exact icon resolution: 32×32, 64×64, 128×128, or 256×256 px',
      'Preserves transparent PNG/WEBP backgrounds inside the ICO container',
      'Built locally inside your browser — no watermarks or uploads',
    ],
    processingNote:
      'CONVERTLY encodes a real ICO container embedding PNG pixel data directly in your browser. Open Advanced settings to pick your target icon size.',
    faq: [
      {
        question: 'Which ICO size should I choose for a website favicon?',
        answer:
          '32×32 works well for browser tabs, while 128×128 or 256×256 is best for high-DPI displays and Windows desktop icons.',
      },
      {
        question: 'Does the ICO keep transparency?',
        answer:
          'Yes, when your source image (such as a PNG or WEBP) has a transparent background, alpha transparency is preserved.',
      },
    ],
    relatedSlugs: ['/png-to-webp', '/webp-to-png', '/jpg-to-png', '/png-to-jpg'],
    imageTargetFormat: 'ico',
  },

  // ── PDF TOOLS ────────────────────────────────────────────────────────────────
  {
    slug: '/pdf-to-jpg',
    category: 'pdf',
    label: 'PDF to JPG',
    fromLabel: 'PDF',
    toLabel: 'JPG',
    title: 'PDF to JPG Converter — Export Pages Locally | CONVERTLY',
    description:
      'Convert PDF pages to sharp JPG images directly in your browser with PDF.js. Pick custom page ranges, resolution scale, and ZIP download.',
    h1: 'PDF to JPG Converter',
    intro:
      'Render every page or a custom range from any PDF document into high-resolution JPG images right on your device — private enough for contracts, invoices, and slides.',
    highlights: [
      'Adjust render scale (1× to 3×) and JPG quality for crisp readable text',
      'Convert all pages or specify custom ranges like "1-3, 5"',
      'Download individual pages or grab everything at once as a ZIP',
    ],
    processingNote:
      'Rendered locally using Mozilla PDF.js inside your browser. Sensitive PDFs never leave your device.',
    faq: [
      {
        question: 'Are my PDFs uploaded anywhere during conversion?',
        answer:
          'No. Every page is decoded and rendered onto a local browser canvas. Your PDF stays completely on your device.',
      },
      {
        question: 'Can I convert only specific pages?',
        answer:
          'Yes. Switch page selection from All pages to Custom range and enter values like "1-3, 5" before exporting.',
      },
    ],
    relatedSlugs: ['/pdf-to-png', '/pdf-to-webp', '/images-to-pdf', '/split-pdf'],
    pdfSubTool: 'pdf-to-images',
    pdfImageFormat: 'jpeg',
  },
  {
    slug: '/pdf-to-png',
    category: 'pdf',
    label: 'PDF to PNG',
    fromLabel: 'PDF',
    toLabel: 'PNG',
    title: 'PDF to PNG Converter — Crisp Lossless Pages | CONVERTLY',
    description:
      'Export PDF pages as lossless PNG images directly in your browser. Ideal for sharp text, diagrams, and slides with zero file uploads.',
    h1: 'PDF to PNG Converter',
    intro:
      'Convert PDF documents into sharp, artifact-free PNG images that keep fine typography, line art, and charts clean for presentations and documentation.',
    highlights: [
      'Lossless PNG rendering avoids fuzzy edges around small text',
      'Supports 1×, 1.5×, 2×, and 3× export resolution scaling',
      'Private client-side rendering with single or ZIP downloads',
    ],
    processingNote:
      'Powered locally by PDF.js inside your browser with automatic memory cleanup after rendering.',
    faq: [
      {
        question: 'When should I choose PDF to PNG over PDF to JPG?',
        answer:
          'Choose PNG for documents with dense text, charts, vector logos, or UI screenshots where lossless sharpness matters most.',
      },
      {
        question: 'What scale gives print-ready clarity?',
        answer:
          '2× scale produces crisp screen and slide assets; 3× gives extra detail for zooming or print inserts (at larger file sizes).',
      },
    ],
    relatedSlugs: ['/pdf-to-jpg', '/pdf-to-webp', '/images-to-pdf', '/merge-pdf'],
    pdfSubTool: 'pdf-to-images',
    pdfImageFormat: 'png',
  },
  {
    slug: '/pdf-to-webp',
    category: 'pdf',
    label: 'PDF to WEBP',
    fromLabel: 'PDF',
    toLabel: 'WEBP',
    title: 'PDF to WEBP Converter — Web-Ready Page Images | CONVERTLY',
    description:
      'Render PDF pages as lightweight WEBP images locally in your browser. Export custom ranges quickly with compact file sizes for web publishing.',
    h1: 'PDF to WEBP Converter',
    intro:
      'Turn PDF brochures, slide decks, and reports into compact WEBP page images ready for websites, knowledge bases, and CMS galleries.',
    highlights: [
      'Smaller web-ready page images than comparable JPG or PNG exports',
      'Custom page ranges and adjustable render resolution scale',
      'Processed privately on your device with instant ZIP bundling',
    ],
    processingNote:
      'Rendered inside your browser with PDF.js and encoded via native WebP support. No server uploads.',
    faq: [
      {
        question: 'Can I preview pages before downloading?',
        answer:
          'After conversion completes, each exported WEBP page appears with its exact file size and an individual download button alongside the Download all (.zip) option.',
      },
      {
        question: 'Is WEBP better than JPG for embedding PDF pages online?',
        answer:
          'In most cases yes — WEBP delivers sharper text and smaller downloads across all modern browsers.',
      },
    ],
    relatedSlugs: ['/pdf-to-jpg', '/pdf-to-png', '/jpg-to-webp', '/images-to-pdf'],
    pdfSubTool: 'pdf-to-images',
    pdfImageFormat: 'webp',
  },
  {
    slug: '/images-to-pdf',
    category: 'pdf',
    label: 'Images to PDF',
    fromLabel: 'IMG',
    toLabel: 'PDF',
    title: 'Images to PDF Converter — Combine Photos to PDF | CONVERTLY',
    description:
      'Combine JPG, PNG, WEBP, HEIC, BMP, or TIFF images into one ordered PDF document in your browser. Set A4, Letter, or original page sizing.',
    h1: 'Images to PDF Converter',
    intro:
      'Assemble multiple images into a polished, multi-page PDF document. Reorder pages, pick A4, Letter, or original image dimensions, and customize margins and orientation.',
    highlights: [
      'Drag/move images into any order before generating your PDF',
      'Supports A4, US Letter, or exact original image page size with optional margins',
      'Built entirely on your device using pdf-lib — zero cloud uploads',
    ],
    processingNote:
      'Your images are assembled locally into a PDF byte stream inside your browser and downloaded directly to disk.',
    faq: [
      {
        question: 'Which image formats can I combine into a PDF?',
        answer:
          'You can mix JPG, PNG, WEBP, AVIF, HEIC, BMP, TIFF, ICO, and GIF files in a single PDF document.',
      },
      {
        question: 'How do I avoid cropping wide or tall photos?',
        answer:
          'Use "Contain" fit mode with "Auto" orientation or choose "Original size" so every image appears complete without clipping.',
      },
    ],
    relatedSlugs: ['/jpg-to-pdf', '/merge-pdf', '/split-pdf', '/pdf-to-jpg'],
    pdfSubTool: 'images-to-pdf',
  },
  {
    slug: '/merge-pdf',
    category: 'pdf',
    label: 'Merge PDF',
    fromLabel: 'PDF',
    toLabel: 'PDF',
    title: 'Merge PDF Files Online — Private & Local | CONVERTLY',
    description:
      'Combine multiple PDF documents into one file in your preferred order, right inside your browser. Zero uploads, watermarks, or sign-ups.',
    h1: 'Merge PDF Files',
    intro:
      'Join contracts, receipts, reports, or scanned packets into a single clean PDF in seconds. Reorder files before merging and name the output document however you like.',
    highlights: [
      'Preserves original vector text, fonts, and page dimensions',
      'Reorder documents easily and inspect page counts before merging',
      'Runs 100% locally in your browser for sensitive documents',
    ],
    processingNote:
      'Merged directly in memory using pdf-lib. Your PDF files never travel over the internet.',
    faq: [
      {
        question: 'Will merging PDFs degrade text or image quality?',
        answer:
          'No. Original page objects are copied directly into the combined document without rasterizing text.',
      },
      {
        question: 'Is there a watermark or page limit?',
        answer:
          'No watermarks and no account required. Practical limits depend only on your device memory and browser file-size guard.',
      },
    ],
    relatedSlugs: ['/split-pdf', '/images-to-pdf', '/pdf-to-jpg', '/pdf-to-png'],
    pdfSubTool: 'merge-pdf',
  },
  {
    slug: '/split-pdf',
    category: 'pdf',
    label: 'Split PDF',
    fromLabel: 'PDF',
    toLabel: 'PDF',
    title: 'Split & Extract PDF Pages — Local Browser Tool | CONVERTLY',
    description:
      'Split PDFs into individual pages or extract custom page ranges directly in your browser. Download results separately or bundled as a ZIP.',
    h1: 'Split & Extract PDF',
    intro:
      'Break large PDF documents into single-page files or extract custom ranges like "1-2, 3-4" privately inside your browser with no remote upload.',
    highlights: [
      'Three modes: every page, extract specific pages, or custom ranges',
      'Download individual output PDFs or export all parts as a ZIP archive',
      'Preserves original vector quality with zero server processing',
    ],
    processingNote:
      'Processed locally with pdf-lib in your browser. Only you have access to the original and split documents.',
    faq: [
      {
        question: 'How should I enter custom page ranges?',
        answer:
          'Separate ranges or single pages with commas — for example, "1-3, 5, 7-9" creates separate PDF outputs matching each entry.',
      },
      {
        question: 'Does splitting flatten searchable text?',
        answer:
          'No. Extracted pages retain selectable text and embedded graphics intact.',
      },
    ],
    relatedSlugs: ['/merge-pdf', '/pdf-to-jpg', '/pdf-to-png', '/images-to-pdf'],
    pdfSubTool: 'split-pdf',
  },

  // ── ARCHIVE TOOLS ────────────────────────────────────────────────────────────
  {
    slug: '/create-zip',
    category: 'archives',
    label: 'Create ZIP',
    fromLabel: 'FILES',
    toLabel: 'ZIP',
    title: 'Create ZIP Archive — Compress Files Locally | CONVERTLY',
    description:
      'Bundle and compress multiple files into a standard ZIP archive right inside your browser with JSZip. Adjustable compression and zero uploads.',
    h1: 'Create ZIP Archive',
    intro:
      'Package multiple images, documents, or assets into one clean `.zip` file ready for sharing or backup, with adjustable DEFLATE compression levels.',
    highlights: [
      'Handles duplicate filenames safely without overwriting entries',
      'Choose compression strength from fast store to maximum DEFLATE',
      'Runs completely locally — ideal for confidential file bundles',
    ],
    processingNote:
      'Archived inside your browser with JSZip. None of your files are transmitted to an external server.',
    faq: [
      {
        question: 'Can I set a custom name for the ZIP file?',
        answer:
          'Yes. Enter your preferred filename before building the archive; the `.zip` extension is added automatically if omitted.',
      },
      {
        question: 'Are RAR or 7Z creation supported?',
        answer:
          'No. Browser processing reliably supports standard ZIP only; unsupported archive formats are clearly marked.',
      },
    ],
    relatedSlugs: ['/extract-zip', '/images-to-pdf', '/merge-pdf', '/jpg-to-webp'],
    archiveSubTool: 'create-zip',
  },
  {
    slug: '/extract-zip',
    category: 'archives',
    label: 'Extract ZIP',
    fromLabel: 'ZIP',
    toLabel: 'FILES',
    title: 'Extract ZIP Files — Inspect & Unzip Locally | CONVERTLY',
    description:
      'Inspect ZIP archive contents and extract individual files directly in your browser using JSZip. Safe, private, and instant with zero uploads.',
    h1: 'Extract ZIP Archive',
    intro:
      'Open `.zip` packages in your browser to inspect folders, check file sizes, and download individual entries without installing extra archive software.',
    highlights: [
      'Lists every file and directory with exact extracted sizes',
      'Download individual files safely straight from browser memory',
      'Private local extraction — nothing leaves your device',
    ],
    processingNote:
      'Extracted locally via JSZip. Encrypted ZIPs, RAR, 7Z, and TAR formats are not supported in-browser.',
    faq: [
      {
        question: 'Does Extract ZIP work for password-protected archives?',
        answer:
          'Standard unencrypted ZIP files are supported. Password-protected archives and formats like RAR or 7Z require desktop archive software.',
      },
      {
        question: 'Can I download just one file from inside a ZIP?',
        answer:
          'Yes. Once opened, click the download button beside any single file entry without extracting the entire archive.',
      },
    ],
    relatedSlugs: ['/create-zip', '/pdf-to-jpg', '/jpg-to-webp', '/merge-pdf'],
    archiveSubTool: 'extract-zip',
  },
];

export const CONVERSION_PAGE_BY_SLUG = new Map<string, ConversionLandingSpec>(
  CONVERSION_PAGES.map((p) => [p.slug, p])
);

export const IMAGE_CONVERSION_PAGES = CONVERSION_PAGES.filter((p) => p.category === 'images');
export const PDF_CONVERSION_PAGES = CONVERSION_PAGES.filter((p) => p.category === 'pdf');
export const ARCHIVE_CONVERSION_PAGES = CONVERSION_PAGES.filter((p) => p.category === 'archives');

export function normalizePathname(rawPath: string): string {
  if (!rawPath || rawPath === '/') return '/';
  const withoutTrailing = rawPath.replace(/\/+$/, '');
  return (withoutTrailing || '/').toLowerCase();
}

export interface ResolvedLocation {
  kind: 'static' | 'conversion' | 'not-found';
  route: RouteId;
  canonicalPath: string;
  title: string;
  description: string;
  indexable: boolean;
  breadcrumbLabel: string;
  conversionPage?: ConversionLandingSpec;
}

export function resolvePathname(rawPath: string): ResolvedLocation {
  const path = normalizePathname(rawPath);

  const conv = CONVERSION_PAGE_BY_SLUG.get(path);
  if (conv) {
    return {
      kind: 'conversion',
      route: conv.category,
      canonicalPath: conv.slug,
      title: conv.title,
      description: conv.description,
      indexable: true,
      breadcrumbLabel: conv.label,
      conversionPage: conv,
    };
  }

  for (const s of STATIC_ROUTES) {
    if (s.route === 'not-found') continue;
    if (s.path === path || (s.aliases && s.aliases.includes(path))) {
      return {
        kind: 'static',
        route: s.route,
        canonicalPath: s.path,
        title: s.title,
        description: s.description,
        indexable: s.indexable,
        breadcrumbLabel: s.breadcrumbLabel,
      };
    }
  }

  const nf = STATIC_ROUTES.find((s) => s.route === 'not-found')!;
  return {
    kind: 'not-found',
    route: 'not-found',
    canonicalPath: path,
    title: nf.title,
    description: nf.description,
    indexable: false,
    breadcrumbLabel: nf.breadcrumbLabel,
  };
}

export function getCanonicalPathForRoute(route: RouteId): string {
  const found = STATIC_ROUTES.find((s) => s.route === route);
  return found ? found.path : '/';
}
