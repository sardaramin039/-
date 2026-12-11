import { Component, ChangeDetectionStrategy, computed, inject, signal } from '@angular/core';
import { PublishingExportFormat } from './publishing-studio-modal.component';
import { WorkspaceStoreService, type BookPart } from '../services/workspace-store.service';
import { WorkspaceWorkflowService } from '../services/workspace-workflow.service';
import { WorkspaceWritingService } from '../services/workspace-writing.service';
import { ManuscriptEditorialService } from '../services/manuscript-editorial.service';
import { ManuscriptJobQueueService } from '../services/manuscript-job-queue.service';

@Component({
  selector: 'app-workspace-window-two',
  imports: [],
  templateUrl: './workspace-window-two.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class WorkspaceWindowTwoComponent {
  readonly store = inject(WorkspaceStoreService);
  private readonly workflow = inject(WorkspaceWorkflowService);
  private readonly writing = inject(WorkspaceWritingService);
  private readonly editorial = inject(ManuscriptEditorialService);
  private readonly jobQueue = inject(ManuscriptJobQueueService);

  readonly activeWindow = this.store.activeWindow;
  readonly projectTitle = this.store.projectTitle;
  readonly writingType = this.store.writingType;
  readonly academicLevel = this.store.academicLevel;
  readonly targetPages = this.store.targetPages;
  readonly totalWords = this.store.totalWords;
  readonly parts = this.store.parts;
  readonly isReviewingStructure = this.store.isReviewingStructure;
  readonly isAutoWriting = this.store.isAutoWriting;
  readonly isAutoHumanizing = this.store.isAutoHumanizing;
  readonly isBusyWriting = this.store.isBusyWriting;
  readonly isAuditingManuscript = this.editorial.isAuditingManuscript;
  readonly lastAuditSummary = this.editorial.lastAuditSummary;
  readonly pendingResumeJob = this.jobQueue.pendingResumeJob;
  readonly activeJob = this.jobQueue.activeJob;
  readonly showAuditReport = signal<boolean>(false);
  readonly activeWritingPartId = this.store.activeWritingPartId;
  readonly isPublishingStudioOpen = this.store.isPublishingStudioOpen;
  readonly hasWrittenParts = computed(() => this.parts().some((p) => p.content.trim().length > 0));
  readonly canStopWriting = computed(() => this.isAutoWriting() || this.isAutoHumanizing() || this.activeWritingPartId() !== null);

  readVal(e: Event): string { return this.store.readVal(e); }
  countOpenNotes(part: BookPart): number { return (part.reviewNotes || []).filter((n) => !n.resolved).length; }
  updatePartTitle(i: number, title: string) { this.workflow.updatePartTitle(i, title); }
  openPartInspector(part: BookPart) { this.writing.openPartInspector(part); }
  addNewPartManual() {
    this.store.addNewPartManual();
    this.workflow.scheduleSaveBookToIdb();
  }
  movePartOrder(i: number, dir: number) {
    this.store.movePartOrder(i, dir);
    this.workflow.scheduleSaveBookToIdb();
  }
  removePartManual(i: number) {
    this.store.removePartManual(i);
    this.workflow.scheduleSaveBookToIdb();
  }
  writeSinglePart(index: number) { return this.writing.writeSinglePart(index); }
  humanizeSinglePart(index: number) { return this.writing.humanizeSinglePart(index); }
  cancelActiveWriting() { this.writing.cancelActiveWriting(); }
  reviewStructureAndTitles() { return this.writing.reviewStructureAndTitles(); }
  async runManuscriptLanguageAudit() {
    const summary = await this.editorial.auditAndFixAllManuscriptChapters(true);
    if (summary) this.showAuditReport.set(true);
  }
  toggleAutoWrite() { return this.writing.toggleAutoWrite(); }
  toggleAutoHumanize() { return this.writing.toggleAutoHumanize(); }
  resumePendingJob() { return this.writing.resumePendingJob(); }
  dismissPendingJob() { this.jobQueue.dismissJob(); }
  saveAllAsBook(format: PublishingExportFormat) { return this.workflow.saveAllAsBook(format); }
}

