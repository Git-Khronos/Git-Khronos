import { Directive, ElementRef, inject, input, OnChanges, SimpleChanges } from '@angular/core';
import { iconPrimitives, type IconName } from './icon-shapes';
export type { IconName } from './icon-shapes';

const templates = new Map<IconName, SVGSVGElement>();
const SVG_NS = 'http://www.w3.org/2000/svg';

// Clone only fixed catalogue data. Size, stroke and inherited color belong
// to the mounted copy; no user-controlled text is parsed as markup.
function glyph(doc: Document, name: IconName): SVGSVGElement {
  let template = templates.get(name);
  if (!template) {
    template = doc.createElementNS(SVG_NS, 'svg');
    template.setAttribute('viewBox', '0 0 24 24');
    template.setAttribute('fill', 'none');
    template.setAttribute('stroke', 'currentColor');
    template.setAttribute('stroke-linecap', 'round');
    template.setAttribute('stroke-linejoin', 'round');
    template.setAttribute('aria-hidden', 'true');
    for (const { kind, ...attributes } of iconPrimitives(name)) {
      const node = doc.createElementNS(SVG_NS, kind);
      for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
      template.appendChild(node);
    }
    templates.set(name, template);
  }
  return template.cloneNode(true) as SVGSVGElement;
}

// The icon has no child bindings or projected content. A directive avoids
// constructing a component view and running a static query for each glyph.
@Directive({ selector: 'gk-icon' })
export class IconComponent implements OnChanges {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private svg?: SVGSVGElement;
  readonly name = input.required<IconName>();
  readonly size = input(16);
  readonly strokeWidth = input(1.8);

  ngOnChanges(changes: SimpleChanges): void {
    if (!this.svg || changes['name']) {
      this.svg = glyph(this.host.ownerDocument, this.name());
      this.host.replaceChildren(this.svg);
    }
    this.svg.setAttribute('width', String(this.size()));
    this.svg.setAttribute('height', String(this.size()));
    this.svg.setAttribute('stroke-width', String(this.strokeWidth()));
  }
}
