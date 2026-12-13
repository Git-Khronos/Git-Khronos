import { ChangeDetectionStrategy, Component, ElementRef, input, OnChanges, OnInit, SimpleChanges, ViewChild } from '@angular/core';
import { iconPrimitives, type IconName } from './icon-shapes';
export type { IconName } from './icon-shapes';

// Only the fixed catalogue geometry is shared. Never cache a mounted SVG:
// its size, stroke and inherited color belong to an individual control.
const templates = new Map<IconName, DocumentFragment>();

@Component({
  selector: 'gk-icon',
  template: `
    <svg #glyph
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      [attr.width]="size()"
      [attr.height]="size()"
      [attr.stroke-width]="strokeWidth()"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    ></svg>
  `,
  styles: `:host { display: inline-flex; align-items: center; justify-content: center; line-height: 0; }`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IconComponent implements OnInit, OnChanges {
  @ViewChild('glyph', { static: true }) private glyph!: ElementRef<SVGSVGElement>;
  readonly name = input.required<IconName>();
  readonly size = input(16);
  readonly strokeWidth = input(1.8);

  ngOnInit(): void {
    this.draw();
  }

  ngOnChanges(changes: SimpleChanges): void {
    // The first input assignment precedes the static view query.
    const name = changes['name'];
    if (name && !name.firstChange) this.draw();
  }

  private draw(): void {
    const svg = this.glyph.nativeElement;
    const name = this.name();
    let template = templates.get(name);
    if (!template) {
      const shapes = iconPrimitives(name);
      if (!shapes.length) {
        svg.replaceChildren();
        return;
      }
      const doc = svg.ownerDocument;
      template = doc.createDocumentFragment();
      // Tags and attributes come only from the project's typed shape table.
      for (const { kind, ...attributes } of shapes) {
        const node = doc.createElementNS('http://www.w3.org/2000/svg', kind);
        for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
        template.appendChild(node);
      }
      templates.set(name, template);
    }
    svg.replaceChildren(template.cloneNode(true));
  }
}
