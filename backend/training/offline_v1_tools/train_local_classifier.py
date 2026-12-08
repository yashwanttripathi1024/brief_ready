#!/usr/bin/env python3
"""Train a local word+character TF-IDF multi-task classifier.

Candidate synthetic rows are allowed only for a provisional experiment. No API or
pretrained model is used. Artifacts are stored using BriefReady's expected filenames.
"""
from __future__ import annotations
import argparse, hashlib, json, os, sys
from pathlib import Path
from typing import Any
import joblib
import numpy as np
from scipy.sparse import hstack
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import SGDClassifier
from sklearn.multiclass import OneVsRestClassifier
from sklearn.preprocessing import LabelEncoder, MultiLabelBinarizer


def load(path: str) -> list[dict]:
    out=[]
    with open(path,encoding="utf-8") as f:
        for n,line in enumerate(f,1):
            if line.strip():
                try: row=json.loads(line)
                except Exception as exc: raise ValueError(f"invalid JSON at {path}:{n}") from exc
                if not isinstance(row,dict): raise ValueError(f"row is not an object at {path}:{n}")
                out.append(row)
    return out

def assert_safe(rows, name):
    bad=[r for r in rows if r.get("annotation_status") not in {"reviewed","final"}]
    if bad:
        print(f"NOTICE: {name} contains {len(bad)} synthetic/unreviewed candidate records; result is provisional.")

def groups(rows): return {str(r["source_group_id"]) for r in rows if r.get("source_group_id")}

def fit_features(train, val):
    word=TfidfVectorizer(analyzer="word",ngram_range=(1,2),min_df=2,max_df=.99,sublinear_tf=True,strip_accents=None,max_features=40000)
    char=TfidfVectorizer(analyzer="char_wb",ngram_range=(2,5),min_df=2,max_df=.99,sublinear_tf=True,max_features=80000)
    Xw=word.fit_transform([r["text"] for r in train]); Xc=char.fit_transform([r["text"] for r in train])
    Vw=word.transform([r["text"] for r in val]); Vc=char.transform([r["text"] for r in val])
    return word,char,hstack([Xw,Xc]).tocsr(),hstack([Vw,Vc]).tocsr()

def probs(model,X): return np.asarray(model.predict_proba(X))

def tune_thresholds(scores, truth):
    thresholds=[]
    for j in range(truth.shape[1]):
        best=( -1.0, .5)
        for t in np.linspace(.15,.85,15):
            pred=scores[:,j]>=t; actual=truth[:,j].astype(bool)
            tp=np.logical_and(pred,actual).sum(); fp=np.logical_and(pred,~actual).sum(); fn=np.logical_and(~pred,actual).sum()
            p=tp/(tp+fp) if tp+fp else 0.0; r=tp/(tp+fn) if tp+fn else 0.0
            f=2*p*r/(p+r) if p+r else 0.0
            if f>best[0] or (f==best[0] and t>best[1]): best=(float(f),float(t))
        thresholds.append(best[1])
    return thresholds

def fit_multilabel(train,val,X,V,field,seed):
    tr=[r.get(field,[]) for r in train]; va=[r.get(field,[]) for r in val]
    mlb=MultiLabelBinarizer(); y=mlb.fit_transform(tr)
    if y.shape[1]==0: return None
    active=[j for j in range(y.shape[1]) if 0<int(y[:,j].sum())<len(train)]
    if not active: return None
    classes=[str(mlb.classes_[j]) for j in active]
    ytr=y[:,active]; yv=mlb.transform(va)[:,active]
    model=OneVsRestClassifier(SGDClassifier(loss="log_loss",max_iter=45,tol=1e-3,alpha=2e-5,class_weight="balanced",random_state=seed), n_jobs=2)
    model.fit(X,ytr)
    score=probs(model,V)
    thresholds=tune_thresholds(score,yv)
    return {"kind":"multilabel","classes":classes,"model":model,"thresholds":thresholds,"excluded_single_class":[str(mlb.classes_[j]) for j in range(y.shape[1]) if j not in active]}

def fit_single(train,X,field,extractor,seed):
    vals=[extractor(r) for r in train]
    if any(v is None for v in vals): return None
    enc=LabelEncoder(); y=enc.fit_transform([str(v) for v in vals])
    if len(enc.classes_)<2: return None
    model=SGDClassifier(loss="log_loss",max_iter=55,tol=1e-3,alpha=2e-5,class_weight="balanced",random_state=seed)
    model.fit(X,y)
    return {"kind":"single","classes":[str(v) for v in enc.classes_],"encoder":enc,"model":model}

def hash_group(group): return hashlib.sha256(group.encode()).hexdigest()

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--train",default="splits/train.jsonl"); ap.add_argument("--validation",default="splits/validation.jsonl")
    ap.add_argument("--output",default="artifacts/local_v1"); ap.add_argument("--seed",type=int,default=42)
    args=ap.parse_args()
    train=load(args.train); val=load(args.validation)
    if not train or not val: raise SystemExit("train or validation split is empty")
    assert_safe(train,"train"); assert_safe(val,"validation")
    overlap=groups(train)&groups(val)
    if overlap: raise SystemExit(f"source-group leakage between train and validation: {len(overlap)}")
    for name,rows in (("train",train),("validation",val)):
        for row in rows:
            if not isinstance(row.get("text"),str) or not row["text"].strip(): raise SystemExit(f"invalid text in {name}")
            if not isinstance(row.get("requirement_categories"),list) or not isinstance(row.get("intent_labels"),list): raise SystemExit(f"invalid labels in {name}")
    word,char,X,V=fit_features(train,val)
    category=fit_multilabel(train,val,X,V,"requirement_categories",args.seed)
    intent=fit_multilabel(train,val,X,V,"intent_labels",args.seed)
    if category is None or intent is None: raise SystemExit("required category or intent head could not be trained")
    auxiliary={"intent_labels":intent}
    tasks={
      "domain":lambda r:r.get("domain"),"project_domain":lambda r:r.get("project_domain"),
      "language":lambda r:r.get("language"),"requirement_type":lambda r:r.get("requirement_type"),
      "polarity":lambda r:r.get("polarity"),"modality":lambda r:r.get("modality"),
      "ambiguity":lambda r:(r.get("ambiguity") or {}).get("is_ambiguous"),
      "dependency":lambda r:(r.get("dependency") or {}).get("has_dependency"),
      "contradiction":lambda r:(r.get("contradiction") or {}).get("has_contradiction"),
    }
    for field,extractor in tasks.items():
        fitted=fit_single(train,X,field,extractor,args.seed)
        if fitted is not None: auxiliary[field]=fitted
    output=Path(args.output); output.mkdir(parents=True,exist_ok=True)
    joblib.dump(word,output/"vectorizer.joblib",compress=3)
    joblib.dump((word,char),output/"vectorizer_pair.joblib",compress=3)
    joblib.dump(category["model"],output/"classifier.joblib",compress=3)
    encoder=MultiLabelBinarizer(classes=category["classes"]); encoder.fit([category["classes"]])
    joblib.dump(encoder,output/"label_encoder.joblib",compress=3)
    joblib.dump(auxiliary,output/"auxiliary_models.joblib",compress=3)
    thresholds={"requirement_categories":dict(zip(category["classes"],category["thresholds"])),"intent_labels":dict(zip(intent["classes"],intent["thresholds"]))}
    (output/"thresholds.json").write_text(json.dumps(thresholds,indent=2),encoding="utf-8")
    train_bytes=Path(args.train).read_bytes(); val_bytes=Path(args.validation).read_bytes()
    fp=hashlib.sha256(train_bytes+val_bytes).hexdigest()
    version=f"briefready-nlp-offline-v1-seed{args.seed}-{fp[:12]}"
    (output/"model_version.txt").write_text(version+"\n",encoding="utf-8")
    config={
      "seed":args.seed,"n_train":len(train),"n_validation":len(val),
      "n_category_labels":len(category["classes"]),"n_intent_labels":len(intent["classes"]),
      "auxiliary_heads":sorted(auxiliary),"model_version":version,"dataset_fingerprint":fp,
      "training_data_reviewed":all(r.get("annotation_status") in {"reviewed","final"} for r in train),
      "provisional_candidate_data_allowed":True,"provenance":"synthetic","annotation_status":"candidate",
      "train_source_group_hashes":sorted(hash_group(g) for g in groups(train)),
      "validation_source_group_hashes":sorted(hash_group(g) for g in groups(val)),
      "feature_extraction":"word_tfidf_1_2gram_plus_char_wb_2_5gram",
      "estimator":"SGDClassifier(loss=log_loss) one-vs-rest; local CPU training",
      "sklearn_version":__import__("sklearn").__version__,"numpy_version":np.__version__,
    }
    (output/"training_config.json").write_text(json.dumps(config,indent=2),encoding="utf-8")
    print(json.dumps({"status":"trained-provisional","n_train":len(train),"n_validation":len(val),"n_category_labels":len(category["classes"]),"n_intent_labels":len(intent["classes"]),"auxiliary_heads":sorted(auxiliary),"model_version":version,"artifacts":str(output)},indent=2))

if __name__=="__main__": main()
