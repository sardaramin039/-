import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';

interface WorkflowStageItem {
  id: 'plan' | 'library' | 'write' | 'review' | 'publish';
  order: string;
  label: string;
  metric: string;
  icon: string;
  done: boolean;
  active: boolean;
}

@Component({
  selector: 'app-guided-workflow-stepper',
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav dir="rtl" aria-label="هەنگاوەکانی نووسینی تێز و کتێب"
         class="bg-slate-900/75 border-b border-slate-800 px-3 sm:px-4 py-2">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-1.5">
          @for (stage of stages(); track stage.id) {
            <button type="button" (click)="triggerStage(stage.id)"
                    class="min-h-[34px] px-2.5 py-1 rounded-lg border text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition cursor-pointer"
                    [class.bg-emerald-950]="stage.active"
                    [class.border-emerald-500/60]="stage.active"
                    [class.text-emerald-200]="stage.active"
                    [class.bg-slate-950]="!stage.active && stage.done"
                    [class.border-emerald-700/40]="!stage.active && stage.done"
                    [class.text-emerald-300]="!stage.active && stage.done"
                    [class.bg-slate-950/60]="!stage.active && !stage.done"
                    [class.border-slate-800]="!stage.active && !stage.done"
                    [class.text-slate-300]="!stage.active && !stage.done">
              <span class="material-icons text-sm shrink-0"
                    [class.text-emerald-400]="stage.done || stage.active"
                    [class.text-slate-400]="!stage.done && !stage.active">
                {{ stage.done ? 'check_circle' : stage.icon }}
              </span>
              <span>{{ stage.order }}. {{ stage.label }}</span>
              <span class="text-[11px] font-mono tabular-nums text-slate-400">· {{ stage.metric }}</span>
            </button>
          }
        </div>
        <div class="text-[11px] font-mono tabular-nums text-slate-400 whitespace-nowrap shrink-0">
          تەواوبوونی بەشەکان: {{ writtenPartsCount() }}/{{ partsCount() }}
        </div>
      </div>
    </nav>
  `
})
export class GuidedWorkflowStepperComponent {
  activeWindow = input<'window1' | 'window2'>('window1');
  hasProjectTitle = input<boolean>(false);
  ragDocCount = input<number>(0);
  partsCount = input<number>(0);
  writtenPartsCount = input<number>(0);
  lockedTermsCount = input<number>(0);
  readinessPassedCount = input<number>(0);
  readinessTotalChecks = input<number>(7);
  readyForSubmission = input<boolean>(false);

  goWindow1 = output<void>();
  openLibrary = output<void>();
  goWindow2 = output<void>();
  openGlossary = output<void>();
  openPublishing = output<void>();

  readonly stages = computed<WorkflowStageItem[]>(() => {
    const planDone = this.hasProjectTitle() && this.partsCount() > 0;
    const libraryDone = this.ragDocCount() > 0;
    const writeDone = this.partsCount() > 0 && this.writtenPartsCount() >= this.partsCount();
    const reviewDone = this.writtenPartsCount() > 0 && this.lockedTermsCount() > 0;
    const publishDone = this.readyForSubmission();
    const win = this.activeWindow();

    return [
      {
        id: 'plan',
        order: '١',
        label: 'پلان و زانیاری',
        metric: `${this.partsCount()} بەش`,
        icon: 'tune',
        done: planDone,
        active: win === 'window1' && !planDone,
      },
      {
        id: 'library',
        order: '٢',
        label: 'کتێبخانە و سەرچاوە',
        metric: `${this.ragDocCount()} فایل`,
        icon: 'local_library',
        done: libraryDone,
        active: win === 'window1' && planDone && !libraryDone,
      },
      {
        id: 'write',
        order: '٣',
        label: 'نووسینی بەشەکان',
        metric: `${this.writtenPartsCount()}/${this.partsCount()}`,
        icon: 'edit_document',
        done: writeDone,
        active: win === 'window2' && !writeDone,
      },
      {
        id: 'review',
        order: '٤',
        label: 'وردبینی و زاراوە',
        metric: `${this.lockedTermsCount()} زاراوە`,
        icon: 'sync_lock',
        done: reviewDone,
        active: win === 'window2' && writeDone && !reviewDone,
      },
      {
        id: 'publish',
        order: '٥',
        label: 'چاپ و بەرگری',
        metric: `${this.readinessPassedCount()}/${this.readinessTotalChecks()}`,
        icon: 'publish',
        done: publishDone,
        active: writeDone && reviewDone,
      },
    ];
  });

  triggerStage(id: WorkflowStageItem['id']): void {
    if (id === 'plan') { this.goWindow1.emit(); return; }
    if (id === 'library') { this.openLibrary.emit(); return; }
    if (id === 'write') { this.goWindow2.emit(); return; }
    if (id === 'review') { this.openGlossary.emit(); return; }
    this.openPublishing.emit();
  }
}
