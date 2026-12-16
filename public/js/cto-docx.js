(function (global) {
  'use strict';

  const CRC_TABLE = (function () {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i += 1) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function u16(v) {
    return [v & 0xFF, (v >>> 8) & 0xFF];
  }

  function u32(v) {
    return [v & 0xFF, (v >>> 8) & 0xFF, (v >>> 16) & 0xFF, (v >>> 24) & 0xFF];
  }

  function buildZip(entries) {
    const encoder = new TextEncoder();
    const localChunks = [];
    const centralChunks = [];
    let offset = 0;
    let centralSize = 0;

    entries.forEach((entry) => {
      const nameBytes = encoder.encode(entry.name);
      const data = entry.data;
      const crc = crc32(data);

      const localHeader = new Uint8Array([
        ...u32(0x04034b50),
        ...u16(20),
        ...u16(0x0800),
        ...u16(0),
        ...u16(0),
        ...u16(0),
        ...u32(crc),
        ...u32(data.length),
        ...u32(data.length),
        ...u16(nameBytes.length),
        ...u16(0),
      ]);
      localChunks.push(localHeader, nameBytes, data);

      const centralHeader = new Uint8Array([
        ...u32(0x02014b50),
        ...u16(20),
        ...u16(20),
        ...u16(0x0800),
        ...u16(0),
        ...u16(0),
        ...u16(0),
        ...u32(crc),
        ...u32(data.length),
        ...u32(data.length),
        ...u16(nameBytes.length),
        ...u16(0),
        ...u16(0),
        ...u16(0),
        ...u16(0),
        ...u32(0),
        ...u32(offset),
      ]);
      centralChunks.push(centralHeader, nameBytes);
      centralSize += centralHeader.length + nameBytes.length;
      offset += localHeader.length + nameBytes.length + data.length;
    });

    const eocd = new Uint8Array([
      ...u32(0x06054b50),
      ...u16(0),
      ...u16(0),
      ...u16(entries.length),
      ...u16(entries.length),
      ...u32(centralSize),
      ...u32(offset),
      ...u16(0),
    ]);

    return new Blob([...localChunks, ...centralChunks, eocd], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
  }

  function escapeXml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function run(text, opts) {
    opts = opts || {};
    const props = [];
    if (opts.font) props.push('<w:rFonts w:ascii="' + opts.font + '" w:hAnsi="' + opts.font + '"/>');
    if (opts.bold) props.push('<w:b/>');
    if (opts.underline) props.push('<w:u w:val="single"/>');
    if (opts.size) props.push('<w:sz w:val="' + opts.size + '"/><w:szCs w:val="' + opts.size + '"/>');
    const rPr = props.length ? '<w:rPr>' + props.join('') + '</w:rPr>' : '';
    return '<w:r>' + rPr + '<w:t xml:space="preserve">' + escapeXml(text) + '</w:t></w:r>';
  }

  function para(content, opts) {
    opts = opts || {};
    const props = [];
    if (opts.align) props.push('<w:jc w:val="' + opts.align + '"/>');
    if (opts.before || opts.after) {
      props.push(
        '<w:spacing' +
        (opts.before ? ' w:before="' + opts.before + '"' : '') +
        (opts.after ? ' w:after="' + opts.after + '"' : '') +
        '/>'
      );
    }
    const pPr = props.length ? '<w:pPr>' + props.join('') + '</w:pPr>' : '';
    return '<w:p>' + pPr + content + '</w:p>';
  }

  function fieldPara(label, value) {
    const text = String(value == null ? '' : value).trim();
    return para(
      run(label + ': ', { bold: true, size: 22, font: 'Arial' }) +
        run(text || '________________________________', { underline: true, size: 22, font: 'Arial' }),
      { after: 140 }
    );
  }

  function tableCell(text, width, opts) {
    opts = opts || {};
    const borderSides = ['top', 'left', 'bottom', 'right'];
    const cellBorders = '<w:tcBorders>' +
      borderSides.map((s) => '<w:' + s + ' w:val="single" w:sz="8" w:space="0" w:color="000000"/>').join('') +
      '</w:tcBorders>';
    return '<w:tc><w:tcPr>' +
      '<w:tcW w:w="' + width + '" w:type="dxa"/>' +
      cellBorders +
      '<w:tcMar>' +
        '<w:top w:w="30" w:type="dxa"/><w:left w:w="90" w:type="dxa"/>' +
        '<w:bottom w:w="30" w:type="dxa"/><w:right w:w="90" w:type="dxa"/>' +
      '</w:tcMar>' +
      '</w:tcPr>' +
      '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>' +
      (text ? run(text, opts) : '') +
      '</w:p></w:tc>';
  }

  function tableXml(rows) {
    const leftW = 6696;
    const rightW = 4104;
    const sides = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'];
    const borders = '<w:tblBorders>' +
      sides.map((s) => '<w:' + s + ' w:val="single" w:sz="8" w:space="0" w:color="000000"/>').join('') +
      '</w:tblBorders>';
    const grid = '<w:tblGrid><w:gridCol w:w="' + leftW + '"/><w:gridCol w:w="' + rightW + '"/></w:tblGrid>';
    const trs = rows.map((row) => {
      const label = tableCell(row[0], leftW, { bold: true, size: 21, font: 'Arial' });
      const value = tableCell(String(row[1] == null ? '' : row[1]).trim(), rightW, { size: 21, font: 'Arial' });
      return '<w:tr><w:trPr><w:trHeight w:val="340"/></w:trPr>' + label + value + '</w:tr>';
    }).join('');
    return '<w:tbl><w:tblPr><w:tblW w:w="10800" w:type="dxa"/>' +
      borders + '<w:tblLayout w:type="fixed"/></w:tblPr>' + grid + trs + '</w:tbl>';
  }

  function spacer(before, after) {
    return '<w:p><w:pPr>' +
      '<w:spacing w:before="' + (before || 0) + '" w:after="' + (after || 0) + '" w:line="120" w:lineRule="exact"/>' +
      '<w:rPr><w:sz w:val="8"/><w:szCs w:val="8"/></w:rPr>' +
      '</w:pPr></w:p>';
  }

  function buildDocumentXml(fields) {
    const f = fields || {};
    const approved = !!f.approved;
    const disapproved = !!f.disapproved;

    const body = [
      para(run('REQUEST FOR COMPENSATION TIME OFF', { bold: true, size: 24, font: 'Arial' }), {
        align: 'center',
        before: 100,
        after: 280,
      }),

      tableXml([
        ['Name of Employee:', f.name],
        ['Office/Department:', f.officeDept],
        ['Designation:', f.designation],
      ]),
      spacer(0, 120),

      para(run('Details of Request', { bold: true, size: 21, font: 'Arial' }), { after: 80 }),
      tableXml([
        ['Date of Activity Rendered:', f.dateActivity],
        ['Purpose of Activity:', f.purpose],
        ['Place of Assignment:', f.placeAssignment],
        ['Total Hours Rendered:', f.hours],
        ['Date(s) to Use the Compensatory Time Off:', f.datesToUse],
      ]),
      spacer(0, 120),

      para(run('Certification of Immediate Supervisor:', { bold: true, size: 21, font: 'Arial' }), { after: 80 }),
      para(
        run('I hereby certify that ', { size: 21, font: 'Arial' }) +
          run('above', { underline: true, size: 21, font: 'Arial' }) +
          run(' employee rendered service beyond regular working hours as ', { size: 21, font: 'Arial' }) +
          run('stated', { underline: true, size: 21, font: 'Arial' }) +
          run(', and is entitled to compensatory time off:', { size: 21, font: 'Arial' }),
        { align: 'both', after: 120 }
      ),
      tableXml([
        ['Signature over printed name:', f.supervisorName || 'Feliciano C. Ramos Jr'],
        ['Position:', f.supervisorPosition || 'OIC-ICT'],
        ['Date:', f.supervisorDate],
      ]),
      spacer(0, 140),

      para(run('Recommendation:', { bold: true, size: 21, font: 'Arial' }), { after: 80 }),
      para(run(approved ? '\u2611' : '\u2610', { size: 24, font: 'Arial' }), { after: 0 }),
      para(run('Approved', { size: 21, font: 'Arial' }), { after: 60 }),
      para(run(disapproved ? '\u2612' : '\u2610', { size: 24, font: 'Arial' }), { after: 0 }),
      para(run('Disapproved', { size: 21, font: 'Arial' }), { after: 200 }),

      tableXml([
        ['Authorized Official', f.authorizedOfficial || 'DUDLEY S. ROMERO'],
        ['Position:', f.authorizedPosition || 'CHRMO'],
        ['Date:', f.authorizedDate],
      ]),
    ].join('');

    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
      'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
      'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
      'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
      '<w:body>' + body +
      '<w:sectPr>' +
        '<w:headerReference w:type="default" r:id="rId1"/>' +
        '<w:footerReference w:type="default" r:id="rId3"/>' +
        '<w:pgSz w:w="12240" w:h="18720"/>' +
        '<w:pgMar w:top="2820" w:right="720" w:bottom="2880" w:left="720" w:header="0" w:footer="0" w:gutter="0"/>' +
      '</w:sectPr>' +
      '</w:body></w:document>';
  }

  function buildHeaderXml() {
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
      'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
      'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
      'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
      '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/>' +
      '<w:ind w:left="-720" w:right="-720"/>' +
      '<w:jc w:val="center"/></w:pPr><w:r><w:drawing>' +
      '<wp:inline distT="0" distB="0" distL="0" distR="0">' +
      '<wp:extent cx="7772400" cy="1665960"/>' +
      '<wp:docPr id="1" name="Letterhead"/>' +
      '<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>' +
      '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
      '<pic:pic>' +
      '<pic:nvPicPr><pic:cNvPr id="1" name="letterhead.jpg"/><pic:cNvPicPr/></pic:nvPicPr>' +
      '<pic:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
      '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="7772400" cy="1665960"/></a:xfrm>' +
      '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>' +
      '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p></w:hdr>';
  }

  function buildFooterXml() {
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
      'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
      'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
      'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
      '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/>' +
      '<w:ind w:left="-720" w:right="-720"/>' +
      '<w:jc w:val="center"/></w:pPr><w:r><w:drawing>' +
      '<wp:inline distT="0" distB="0" distL="0" distR="0">' +
      '<wp:extent cx="7772400" cy="1765889"/>' +
      '<wp:docPr id="2" name="Footer"/>' +
      '<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>' +
      '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
      '<pic:pic>' +
      '<pic:nvPicPr><pic:cNvPr id="2" name="footer.jpg"/><pic:cNvPicPr/></pic:nvPicPr>' +
      '<pic:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
      '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="7772400" cy="1765889"/></a:xfrm>' +
      '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>' +
      '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p></w:ftr>';
  }

  const CONTENT_TYPES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Default Extension="jpg" ContentType="image/jpeg"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' +
    '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    '</Types>';

  const ROOT_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '</Relationships>';

  const DOC_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' +
    '</Relationships>';

  const HEADER_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/letterhead.jpg"/>' +
    '</Relationships>';

  const FOOTER_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/footer.jpg"/>' +
    '</Relationships>';

  const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:docDefaults>' +
    '<w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault>' +
    '<w:pPrDefault><w:pPr><w:spacing w:after="100" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault>' +
    '</w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
    '</w:styles>';

  function buildBlob(fields, letterheadBytes, footerBytes) {
    const encoder = new TextEncoder();
    const entries = [
      { name: '[Content_Types].xml', data: encoder.encode(CONTENT_TYPES) },
      { name: '_rels/.rels', data: encoder.encode(ROOT_RELS) },
      { name: 'word/document.xml', data: encoder.encode(buildDocumentXml(fields)) },
      { name: 'word/header1.xml', data: encoder.encode(buildHeaderXml()) },
      { name: 'word/footer1.xml', data: encoder.encode(buildFooterXml()) },
      { name: 'word/_rels/document.xml.rels', data: encoder.encode(DOC_RELS) },
      { name: 'word/_rels/header1.xml.rels', data: encoder.encode(HEADER_RELS) },
      { name: 'word/_rels/footer1.xml.rels', data: encoder.encode(FOOTER_RELS) },
      { name: 'word/styles.xml', data: encoder.encode(STYLES) },
      { name: 'word/media/letterhead.jpg', data: letterheadBytes },
      { name: 'word/media/footer.jpg', data: footerBytes },
    ];
    return buildZip(entries);
  }

  async function download(fields, filename) {
    const [res, footerRes] = await Promise.all([
      fetch('images/cto-letterhead.jpg'),
      fetch('images/cto-footer.jpg'),
    ]);
    if (!res.ok) throw new Error('Could not load the letterhead image.');
    if (!footerRes.ok) throw new Error('Could not load the footer image.');
    const letterheadBytes = new Uint8Array(await res.arrayBuffer());
    const footerBytes = new Uint8Array(await footerRes.arrayBuffer());
    const blob = buildBlob(fields, letterheadBytes, footerBytes);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename || 'REQUEST-FOR-COMPENSATION-TIME-OFF.docx';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  global.CtoDocx = { buildBlob, download };
})(typeof window !== 'undefined' ? window : globalThis);
