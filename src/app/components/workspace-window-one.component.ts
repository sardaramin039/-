import { Component, ChangeDetectionStrategy, computed, inject } from '@angular/core';
import { ResearchMethodMultiselectComponent } from './research-method-multiselect.component';
import { WorkspaceStoreService } from '../services/workspace-store.service';
import { WorkspaceWorkflowService } from '../services/workspace-workflow.service';
import { WorkspaceWritingService } from '../services/workspace-writing.service';
import { resolveUniversityTemplate } from '../services/university-templates.helper';

@Component({
  selector: 'app-workspace-window-one',
  imports: [ResearchMethodMultiselectComponent],
  templateUrl: './workspace-window-one.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class WorkspaceWindowOneComponent {
  readonly store = inject(WorkspaceStoreService);
  private readonly workflow = inject(WorkspaceWorkflowService);
  private readonly writing = inject(WorkspaceWritingService);

  readonly darkMode = this.store.darkMode;
  readonly projectTitle = this.store.projectTitle;
  readonly subject = this.store.subject;
  readonly customSubject = this.store.customSubject;
  readonly subjectsList = this.store.subjectsList;
  readonly writingType = this.store.writingType;
  readonly writingTypesList = this.store.writingTypesList;
  readonly academicLevel = this.store.academicLevel;
  readonly levelsList = this.store.levelsList;
  readonly targetPages = this.store.targetPages;
  readonly totalWords = this.store.totalWords;
  readonly calculatedPartsCount = this.store.calculatedPartsCount;
  readonly selectedResearchMethods = this.store.selectedResearchMethods;
  readonly dialecticMode = this.store.dialecticMode;
  readonly copyStyleMode = this.store.copyStyleMode;
  readonly styleSampleText = this.store.styleSampleText;
  readonly styleFileName = this.store.styleFileName;
  readonly comparisonMode = this.store.comparisonMode;
  readonly isComparisonViewerOpen = this.store.isComparisonViewerOpen;
  readonly compareText1 = this.store.compareText1;
  readonly compareFile1Name = this.store.compareFile1Name;
  readonly compareText2 = this.store.compareText2;
  readonly compareFile2Name = this.store.compareFile2Name;
  readonly comparisonAxis = this.store.comparisonAxis;
  readonly temperature = this.store.temperature;
  readonly thinkingTokens = this.store.thinkingTokens;
  readonly outputTokens = this.store.outputTokens;
  readonly coverPageMode = this.store.coverPageMode;
  readonly universityTemplateId = this.store.universityTemplateId;
  readonly universityTemplatesList = this.store.universityTemplatesList;
  readonly activeUniversityTemplate = computed(() => resolveUniversityTemplate(this.universityTemplateId()));
  readonly universityName = this.store.universityName;
  readonly researcherName = this.store.researcherName;
  readonly supervisorName = this.store.supervisorName;
  readonly citationStyle = this.store.citationStyle;
  readonly citationStylesList = this.store.citationStylesList;
  readonly customSourcesMode = this.store.customSourcesMode;
  readonly customSourcesText = this.store.customSourcesText;
  readonly bibImportNotice = this.store.bibImportNotice;
  readonly customOutlineMode = this.store.customOutlineMode;
  readonly customOutlineText = this.store.customOutlineText;
  readonly isReviewingStructure = this.store.isReviewingStructure;
  readonly isBusyWriting = this.store.isBusyWriting;
  readonly statusMessage = this.store.statusMessage;

  readVal(e: Event): string { return this.store.readVal(e); }
  readNum(e: Event, fb: number): number { return this.store.readNum(e, fb); }
  selectUniversityTemplate(e: Event): void { this.store.applyUniversityTemplate(this.readVal(e)); }
  setTargetPages(e: Event): void {
    const val = Math.max(1, Math.min(2000, Math.round(this.readNum(e, 1))));
    this.targetPages.set(val);
  }
  handleFileUpload(event: Event, target: 'style' | 'comp1' | 'comp2' | 'library') { return this.workflow.handleFileUpload(event, target); }
  importBibRisFile(event: Event) { return this.store.importBibRisFile(event); }
  sendToWindow2() { return this.writing.sendToWindow2(); }
}
