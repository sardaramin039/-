import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';

export interface ResearchMethodologyOption {
  id: string;
  name: string;
  category: string;
  description: string;
}

export const ACADEMIC_RESEARCH_METHODOLOGIES: ReadonlyArray<ResearchMethodologyOption> = [
  { id: 'descriptive', name: 'میتۆدی وەسفی', category: 'میتۆدە بنەڕەتییەکان', description: 'وەسفکردنی وردی دیاردە، داتا و بارودۆخی ئێستا' },
  { id: 'analytical', name: 'میتۆدی شیکاری', category: 'میتۆدە بنەڕەتییەکان', description: 'شیتەڵکردنی پێکهاتە، هۆکار و پەیوەندییە قووڵەکان' },
  { id: 'critical', name: 'میتۆدی ڕەخنەیی', category: 'میتۆدە بنەڕەتییەکان', description: 'هەڵسەنگاندنی ڕەخنەگرانە و دۆزینەوەی کەلێن و پارادۆکسەکان' },
  { id: 'comparative', name: 'میتۆدی بەراوردکاری', category: 'میتۆدە بنەڕەتییەکان', description: 'بەراوردکردنی دیاردە، دەق، سیستەم یان ئەزموونەکان' },
  { id: 'historical', name: 'میتۆدی مێژوویی', category: 'مێژوویی و بەڵگەنامەیی', description: 'شوێنپێهەڵگرتنی پەرەسەندنی مێژوویی و سەرچاوە ڕەسەنەکان' },
  { id: 'documentary', name: 'میتۆدی بەڵگەنامەیی (ئەرشیفی)', category: 'مێژوویی و بەڵگەنامەیی', description: 'پشکنینی بەڵگەنامە فەرمی، ئەرشیف و تۆمارەکان' },
  { id: 'field', name: 'میتۆدی مەیدانی', category: 'مەیدانی و ئاماری', description: 'کۆکردنەوەی داتای ڕاستەوخۆ بە ڕاپرسی، چاوپێکەوتن و تێبینی' },
  { id: 'experimental', name: 'میتۆدی ئەزموونی (تاقیکاری)', category: 'مەیدانی و ئاماری', description: 'تاقیکردنەوەی گۆڕاوەکان و پێوانی هۆکار و دەرەنجام' },
  { id: 'quantitative', name: 'میتۆدی چەندایەتی (ئاماری)', category: 'مەیدانی و ئاماری', description: 'شیکردنەوەی ژمارەیی، هاوکۆلکە و تاقیکردنەوەی ئاماری' },
  { id: 'qualitative', name: 'میتۆدی چۆنایەتی (کوالیتی)', category: 'مەیدانی و ئاماری', description: 'تێگەیشتنی قووڵی مانا، ئەزموون و گوتاری بەشداربووان' },
  { id: 'case_study', name: 'میتۆدی لێکۆڵینەوەی کەیس (Case Study)', category: 'مەیدانی و ئاماری', description: 'لێکۆڵینەوەی چڕ لەسەر نموونە یان حاڵەتێکی دیاریکراو' },
  { id: 'structuralist', name: 'میتۆدی بونیادگەری (پێکهاتەیی)', category: 'دەقناسی و زمانەوانی', description: 'شیکردنەوەی سیستەم و پێکهاتە ناوەکییەکانی دەق و زمان' },
  { id: 'narratology', name: 'میتۆدی گێڕانەوەناسی', category: 'دەقناسی و زمانەوانی', description: 'پشکنینی بونیادی گێڕانەوە، کات، شوێن و گۆشەنیگا' },
  { id: 'discourse', name: 'میتۆدی شیکاریی گوتار', category: 'دەقناسی و زمانەوانی', description: 'شیکردنەوەی پەیوەندیی زمان، دەسەڵات و ئایدۆلۆژیا' },
  { id: 'hermeneutic', name: 'میتۆدی هێرمینۆتیکی (ڕاڤەکاری)', category: 'دەقناسی و زمانەوانی', description: 'ڕاڤەکردن و تەئویلی قووڵی واتاکانی دەق و مەبەستەکان' },
  { id: 'philological', name: 'میتۆدی فیلۆلۆژی و دەقناسی', category: 'دەقناسی و زمانەوانی', description: 'ساغکردنەوەی دەستنووس، ڕەگی وشە و پەرەسەندنی دەق' },
  { id: 'phenomenological', name: 'میتۆدی فینۆمینۆلۆژی (دیاردەناسی)', category: 'کۆمەڵایەتی و فەلسەفی', description: 'پشکنینی ئەزموونی ژیاو و هۆشیاریی مرۆیی لە دیاردەدا' },
  { id: 'ethnographic', name: 'میتۆدی ئەتنۆگرافی', category: 'کۆمەڵایەتی و فەلسەفی', description: 'لێکۆڵینەوەی قووڵی کولتوور، دابونەریت و کۆمەڵگەکان' },
  { id: 'inductive_deductive', name: 'میتۆدی ئیستقرایی و ئیستینباطی', category: 'کۆمەڵایەتی و فەلسەفی', description: 'بەڵگەهێنانەوەی لۆژیکی لە بەشەوە بۆ گشتی و بەپێچەوانەوە' },
  { id: 'legal_doctrinal', name: 'میتۆدی یاسایی و تەئسیلی', category: 'کۆمەڵایەتی و فەلسەفی', description: 'شیکردنەوەی دەقی یاسایی، بڕیارە دادوەری و بنەما فیقهییەکان' }
];

@Component({
  selector: 'app-research-method-multiselect',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="relative w-full" dir="rtl">
      <div class="flex flex-wrap items-center justify-between gap-2 mb-1.5">
        <label class="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
          <span class="material-icons text-sm">science</span>
          <span>ڕێبازەکانی لێکۆڵینەوە (هەڵبژاردنی فرە-ڕێباز / Multi-Select):</span>
        </label>
        <span class="text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-950/80 border border-emerald-700/60 text-emerald-300">
          {{ selectedMethods().length }} ڕێباز دیاریکراوە
        </span>
      </div>

      <button
        type="button"
        (click)="toggleOpen()"
        [attr.aria-expanded]="isOpen()"
        [class]="'w-full px-3.5 py-2.5 rounded-xl border text-right flex items-center justify-between gap-2 transition ' + (darkMode() ? 'bg-slate-950 border-slate-700 text-white hover:border-emerald-500' : 'bg-stone-50 border-stone-300 text-slate-900 hover:border-emerald-600')">
        <span class="text-xs sm:text-sm truncate">
          @if (selectedMethods().length > 0) {
            {{ selectedMethods().join(' + ') }}
          } @else {
            تکایە ڕێبازێک یان زیاتر هەڵبژێرە...
          }
        </span>
        <span class="material-icons text-emerald-400 text-lg shrink-0">
          {{ isOpen() ? 'expand_less' : 'expand_more' }}
        </span>
      </button>

      @if (selectedMethods().length > 0) {
        <div class="flex flex-wrap gap-1.5 mt-2">
          @for (method of selectedMethods(); track method) {
            <span [class]="'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border ' + (darkMode() ? 'bg-emerald-950/70 border-emerald-700/70 text-emerald-200' : 'bg-emerald-50 border-emerald-300 text-emerald-900')">
              <span>{{ method }}</span>
              @if (selectedMethods().length > 1) {
                <button
                  type="button"
                  (click)="removeMethod(method)"
                  [attr.aria-label]="'لابردنی ' + method"
                  class="hover:text-rose-400 transition leading-none">
                  ×
                </button>
              }
            </span>
          }
        </div>
      }

      @if (isOpen()) {
        <div [class]="'mt-2 p-3 rounded-2xl border shadow-2xl space-y-3 ' + (darkMode() ? 'bg-slate-950 border-emerald-700/60 text-slate-100' : 'bg-white border-stone-300 text-slate-900')">
          <div class="flex flex-wrap items-center gap-2">
            <input
              type="text"
              [value]="searchQuery()"
              (input)="onSearchInput($event)"
              placeholder="گەڕان لەناو ٢٠ ڕێبازی لێکۆڵینەوەدا..."
              [class]="'flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border text-xs focus:outline-none focus:border-emerald-500 ' + (darkMode() ? 'bg-slate-900 border-slate-700 text-white' : 'bg-stone-50 border-stone-300 text-slate-900')" />
            <button
              type="button"
              (click)="resetDefaults()"
              class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 text-[11px] font-bold">
              بنەڕەتی (وەسفی + شیکاری)
            </button>
            <button
              type="button"
              (click)="isOpen.set(false)"
              class="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] font-bold">
              تەواو
            </button>
          </div>

          <div class="max-h-72 overflow-y-auto space-y-3 pl-1">
            @for (group of groupedOptions(); track group.category) {
              <div>
                <div class="text-[11px] font-bold text-amber-300 mb-1.5 border-b border-slate-800 pb-1">
                  {{ group.category }}
                </div>
                <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                  @for (opt of group.items; track opt.id) {
                    <label
                      [class]="'flex items-start gap-2 p-2 rounded-xl border cursor-pointer transition text-right ' + (isSelected(opt.name) ? (darkMode() ? 'bg-emerald-950/60 border-emerald-500 text-emerald-100' : 'bg-emerald-50 border-emerald-500 text-emerald-950') : (darkMode() ? 'bg-slate-900/80 border-slate-800 hover:border-slate-600 text-slate-200' : 'bg-stone-50 border-stone-200 hover:border-stone-400 text-slate-800'))">
                      <input
                        type="checkbox"
                        [checked]="isSelected(opt.name)"
                        (change)="toggleMethod(opt.name)"
                        class="mt-0.5 accent-emerald-500 shrink-0" />
                      <span class="flex flex-col min-w-0">
                        <span class="text-xs font-bold leading-snug">{{ opt.name }}</span>
                        <span [class]="'text-[10px] leading-snug mt-0.5 ' + (darkMode() ? 'text-slate-400' : 'text-slate-600')">{{ opt.description }}</span>
                      </span>
                    </label>
                  }
                </div>
              </div>
            }
            @if (groupedOptions().length === 0) {
              <p class="text-xs text-slate-400 text-center py-3">هیچ ڕێبازێک بەم ناوە نەدۆزرایەوە.</p>
            }
          </div>
        </div>
      }
    </div>
  `
})
export class ResearchMethodMultiselectComponent {
  readonly selectedMethods = input<string[]>(['میتۆدی وەسفی', 'میتۆدی شیکاری']);
  readonly darkMode = input<boolean>(true);
  readonly selectedMethodsChange = output<string[]>();

  readonly isOpen = signal<boolean>(false);
  readonly searchQuery = signal<string>('');
  readonly allOptions = ACADEMIC_RESEARCH_METHODOLOGIES;

  readonly groupedOptions = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const filtered = q
      ? this.allOptions.filter(
          (o) =>
            o.name.toLowerCase().includes(q) ||
            o.description.toLowerCase().includes(q) ||
            o.category.toLowerCase().includes(q)
        )
      : this.allOptions;

    const groups = new Map<string, ResearchMethodologyOption[]>();
    for (const item of filtered) {
      const list = groups.get(item.category) || [];
      list.push(item);
      groups.set(item.category, list);
    }
    return Array.from(groups.entries()).map(([category, items]) => ({ category, items }));
  });

  toggleOpen(): void {
    this.isOpen.update((v) => !v);
  }

  onSearchInput(event: Event): void {
    const val = (event.target as HTMLInputElement | null)?.value ?? '';
    this.searchQuery.set(val);
  }

  isSelected(methodName: string): boolean {
    return this.selectedMethods().includes(methodName);
  }

  toggleMethod(methodName: string): void {
    const current = this.selectedMethods();
    if (current.includes(methodName)) {
      if (current.length <= 1) return;
      this.selectedMethodsChange.emit(current.filter((m) => m !== methodName));
      return;
    }
    this.selectedMethodsChange.emit([...current, methodName]);
  }

  removeMethod(methodName: string): void {
    const current = this.selectedMethods();
    if (current.length <= 1) return;
    this.selectedMethodsChange.emit(current.filter((m) => m !== methodName));
  }

  resetDefaults(): void {
    this.selectedMethodsChange.emit(['میتۆدی وەسفی', 'میتۆدی شیکاری']);
    this.searchQuery.set('');
  }
}
