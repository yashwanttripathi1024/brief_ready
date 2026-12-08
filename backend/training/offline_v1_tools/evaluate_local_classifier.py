#!/usr/bin/env python3
"""Fast one-pass evaluation of the local classifier on the untouched test split."""
from __future__ import annotations
import argparse, hashlib, json
from pathlib import Path
import joblib, numpy as np
from scipy.sparse import hstack
from sklearn.metrics import accuracy_score, f1_score, hamming_loss, precision_score, recall_score

def load(path):
    return [json.loads(line) for line in open(path, encoding="utf-8") if line.strip()]

def multilabel_truth(rows, classes, field):
    index={label:i for i,label in enumerate(classes)}
    y=np.zeros((len(rows),len(classes)),dtype=np.uint8)
    for i,row in enumerate(rows):
        for label in row.get(field,[]):
            if label in index: y[i,index[label]]=1
    return y

def make_report(y,pred,classes):
    per={}
    for j,label in enumerate(classes):
        per[label]={
            "precision":float(precision_score(y[:,j],pred[:,j],zero_division=0)),
            "recall":float(recall_score(y[:,j],pred[:,j],zero_division=0)),
            "f1":float(f1_score(y[:,j],pred[:,j],zero_division=0)),
            "support":int(y[:,j].sum()),
        }
    return {
      "subset_accuracy":float(accuracy_score(y,pred)),
      "hamming_loss":float(hamming_loss(y,pred)),
      "macro_f1":float(f1_score(y,pred,average="macro",zero_division=0)),
      "micro_f1":float(f1_score(y,pred,average="micro",zero_division=0)),
      "precision_micro":float(precision_score(y,pred,average="micro",zero_division=0)),
      "recall_micro":float(recall_score(y,pred,average="micro",zero_division=0)),
      "per_label":per,
    }

def main():
    ap=argparse.ArgumentParser(); ap.add_argument('--test',default='splits/test.jsonl'); ap.add_argument('--artifacts',default='artifacts/local_v1'); ap.add_argument('--report',default='eval/local_nlp_report.json'); args=ap.parse_args()
    rows=load(args.test); root=Path(args.artifacts)
    config=json.loads((root/'training_config.json').read_text())
    test_groups={r['source_group_id'] for r in rows}
    train_hashes=set(config['train_source_group_hashes']); val_hashes=set(config['validation_source_group_hashes'])
    test_hashes={hashlib.sha256(g.encode()).hexdigest() for g in test_groups}
    overlaps=(test_hashes&train_hashes)|(test_hashes&val_hashes)
    if overlaps: raise SystemExit(f"source-group leakage detected: {len(overlaps)}")
    word,char=joblib.load(root/'vectorizer_pair.joblib')
    texts=[r['text'] for r in rows]
    X=hstack([word.transform(texts),char.transform(texts)]).tocsr()
    thresholds=json.loads((root/'thresholds.json').read_text())
    category_model=joblib.load(root/'classifier.joblib')
    category_encoder=joblib.load(root/'label_encoder.joblib')
    auxiliary=joblib.load(root/'auxiliary_models.joblib')
    category_classes=list(category_encoder.classes_)
    intent_head=auxiliary['intent_labels']; intent_classes=intent_head['classes']
    print('Predicting requirement categories...', flush=True)
    cat_scores=np.asarray(category_model.predict_proba(X))
    cat_thr=np.array([thresholds['requirement_categories'][c] for c in category_classes])[None,:]
    cat_pred=(cat_scores>=cat_thr).astype(np.uint8)
    cat_true=multilabel_truth(rows,category_classes,'requirement_categories')
    print('Predicting intent labels...', flush=True)
    int_scores=np.asarray(intent_head['model'].predict_proba(X))
    int_thr=np.asarray(intent_head['thresholds'])[None,:]
    int_pred=(int_scores>=int_thr).astype(np.uint8)
    int_true=multilabel_truth(rows,intent_classes,'intent_labels')
    category_report=make_report(cat_true,cat_pred,category_classes)
    intent_report=make_report(int_true,int_pred,intent_classes)
    per_language={}
    for language in ('english','hinglish'):
        idx=np.array([i for i,r in enumerate(rows) if r['language']==language],dtype=int)
        per_language[language]={
          'n':int(len(idx)),
          'category_subset_accuracy':float(accuracy_score(cat_true[idx],cat_pred[idx])),
          'category_macro_f1':float(f1_score(cat_true[idx],cat_pred[idx],average='macro',zero_division=0)),
          'category_micro_f1':float(f1_score(cat_true[idx],cat_pred[idx],average='micro',zero_division=0)),
          'intent_subset_accuracy':float(accuracy_score(int_true[idx],int_pred[idx])),
          'intent_macro_f1':float(f1_score(int_true[idx],int_pred[idx],average='macro',zero_division=0)),
          'intent_micro_f1':float(f1_score(int_true[idx],int_pred[idx],average='micro',zero_division=0)),
        }
    result={
      'status':'evaluated-provisional','model_version':config['model_version'],
      'test_records':len(rows),'test_source_groups':len(test_groups),'source_group_leakage':len(overlaps),
      'category':category_report,'intent':intent_report,'per_language':per_language,
      'test_annotation_status':sorted({r.get('annotation_status') for r in rows}),
      'test_provenance':sorted({r.get('provenance') for r in rows}),
      'warning':'Synthetic, template-generated candidate benchmark. Not a human-reviewed real-world accuracy estimate.'
    }
    output=Path(args.report); output.parent.mkdir(parents=True,exist_ok=True)
    output.write_text(json.dumps(result,indent=2),encoding='utf-8')
    print(json.dumps({
      'status':result['status'],'model_version':result['model_version'],'test_records':len(rows),
      'source_group_leakage':len(overlaps),'category_subset_accuracy':category_report['subset_accuracy'],
      'category_macro_f1':category_report['macro_f1'],
      'category_micro_f1':category_report['micro_f1'],'intent_subset_accuracy':intent_report['subset_accuracy'],
      'intent_macro_f1':intent_report['macro_f1'],
      'intent_micro_f1':intent_report['micro_f1'],'per_language':per_language,'report':str(output)
    },indent=2))
if __name__=='__main__': main()
