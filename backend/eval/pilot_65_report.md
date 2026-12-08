# BriefReady NLP evaluation

This report contains metrics from the held-out test split only.

```json
{
  "status": "evaluated-provisional",
  "n_test": 12,
  "n_labels": 12,
  "macro_f1": 0.3143875732111026,
  "micro_f1": 0.4090909090909091,
  "per_label": {
    "ambiguous_requirements": {
      "precision": 0.3333333333333333,
      "recall": 1.0,
      "f1": 0.5
    },
    "business_requirements": {
      "precision": 0.1111111111111111,
      "recall": 1.0,
      "f1": 0.2
    },
    "contradictions_conflicts": {
      "precision": 0.0,
      "recall": 0.0,
      "f1": 0.0
    },
    "data_integration_workflows": {
      "precision": 0.0,
      "recall": 0.0,
      "f1": 0.0
    },
    "functional_requirements": {
      "precision": 0.6666666666666666,
      "recall": 0.8,
      "f1": 0.7272727272727273
    },
    "missing_information_dependencies": {
      "precision": 0.0,
      "recall": 0.0,
      "f1": 0.0
    },
    "negation_conditions_constraints": {
      "precision": 0.4166666666666667,
      "recall": 1.0,
      "f1": 0.5882352941176471
    },
    "non_functional_requirements": {
      "precision": 0.3333333333333333,
      "recall": 0.5,
      "f1": 0.4
    },
    "performance_scalability_reliability": {
      "precision": 0.0,
      "recall": 0.0,
      "f1": 0.0
    },
    "security_privacy": {
      "precision": 1.0,
      "recall": 0.4,
      "f1": 0.5714285714285714
    },
    "technical_requirements": {
      "precision": 0.375,
      "recall": 0.75,
      "f1": 0.5
    },
    "ui_ux_requirements": {
      "precision": 0.16666666666666666,
      "recall": 1.0,
      "f1": 0.2857142857142857
    }
  },
  "per_language": {
    "english": {
      "precision": 0.3333333333333333,
      "recall": 0.5909090909090909,
      "f1": 0.4262295081967213
    },
    "hinglish": {
      "precision": 0.2777777777777778,
      "recall": 0.5555555555555556,
      "f1": 0.3703703703703704
    }
  },
  "per_domain": {
    "saas": {
      "precision": 0.4,
      "recall": 0.6666666666666666,
      "f1": 0.5
    },
    "marketplace": {
      "precision": 0.5,
      "recall": 0.6666666666666666,
      "f1": 0.5714285714285715
    },
    "mobile_app": {
      "precision": 0.25,
      "recall": 0.4,
      "f1": 0.3076923076923077
    },
    "api": {
      "precision": 0.4166666666666667,
      "recall": 1.0,
      "f1": 0.5882352941176471
    },
    "ecommerce": {
      "precision": 0.2777777777777778,
      "recall": 0.5555555555555556,
      "f1": 0.3703703703703704
    },
    "internal_tool": {
      "precision": 0.0,
      "recall": 0.0,
      "f1": 0.0
    },
    "data_platform": {
      "precision": 0.4,
      "recall": 0.6666666666666666,
      "f1": 0.5
    }
  },
  "unreviewed_test_rows": 12
}
```
