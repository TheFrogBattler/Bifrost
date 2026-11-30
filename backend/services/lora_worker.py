"""Standalone LoRA fine-tuning subprocess worker invoked by Bifrost trainer."""

import argparse
import json
import os
import sys


def emit(payload: dict) -> None:
    print(json.dumps(payload), flush=True)


def format_record(obj: dict) -> str:
    if isinstance(obj.get("messages"), list):
        parts = []
        for m in obj["messages"]:
            if isinstance(m, dict):
                role = m.get("role", "user")
                parts.append(f"<|{role}|>\n{m.get('content', '')}")
        return "\n".join(parts)
    if "instruction" in obj and "output" in obj:
        inp = f"\n### Input:\n{obj['input']}" if obj.get("input") else ""
        return f"### Instruction:\n{obj['instruction']}{inp}\n### Response:\n{obj['output']}"
    if "prompt" in obj and ("response" in obj or "completion" in obj):
        ans = obj.get("response") if "response" in obj else obj.get("completion", "")
        return f"### Prompt:\n{obj['prompt']}\n### Response:\n{ans}"
    if "text" in obj:
        return str(obj["text"])
    return json.dumps(obj, ensure_ascii=False)


def main() -> int:
    parser = argparse.ArgumentParser(description="Bifrost LoRA Fine-Tuning Worker")
    parser.add_argument("--base-model", required=True)
    parser.add_argument("--dataset", required=True)
    parser.add_argument("--output-dir", required=True)
    parser.add_argument("--epochs", type=int, default=3)
    parser.add_argument("--lr", type=float, default=2e-4)
    args = parser.parse_args()

    try:
        import torch
        from datasets import Dataset
        from peft import LoraConfig, get_peft_model
        from transformers import (
            AutoModelForCausalLM,
            AutoTokenizer,
            DataCollatorForLanguageModeling,
            Trainer,
            TrainerCallback,
            TrainingArguments,
        )
    except ImportError as exc:
        emit({"event": "error", "message": f"Missing training dependency: {exc}"})
        return 1

    emit({"event": "status", "message": f"Loading dataset from {args.dataset}..."})
    texts = []
    with open(args.dataset, "r", encoding="utf-8", errors="replace") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                texts.append(format_record(json.loads(line)))
            except json.JSONDecodeError:
                texts.append(line)

    if not texts:
        emit({"event": "error", "message": "Dataset produced 0 training samples."})
        return 1

    device = "cuda" if torch.cuda.is_available() else ("mps" if getattr(torch.backends, "mps", None) and torch.backends.mps.is_available() else "cpu")
    emit({"event": "status", "message": f"Initializing {args.base_model} on {device} ({len(texts)} samples)..."})

    tokenizer = AutoTokenizer.from_pretrained(args.base_model)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token

    dtype = torch.float16 if device in ("cuda", "mps") else torch.float32
    model = AutoModelForCausalLM.from_pretrained(args.base_model, torch_dtype=dtype)

    lora_config = LoraConfig(
        r=8,
        lora_alpha=16,
        lora_dropout=0.05,
        bias="none",
        task_type="CAUSAL_LM",
    )
    model = get_peft_model(model, lora_config)

    ds = Dataset.from_dict({"text": texts})

    def tokenize_fn(batch):
        return tokenizer(batch["text"], truncation=True, max_length=512, padding="max_length")

    tokenized = ds.map(tokenize_fn, batched=True, remove_columns=["text"])

    class ProgressCallback(TrainerCallback):
        def on_log(self, cb_args, state, control, logs=None, **kwargs):
            if not logs:
                return
            loss = logs.get("loss")
            lr = logs.get("learning_rate", args.lr)
            total = max(1, state.max_steps)
            progress = min(99, int((state.global_step / total) * 100))
            emit(
                {
                    "event": "log",
                    "step": state.global_step,
                    "total_steps": total,
                    "epoch": round(state.epoch or 0.0, 2),
                    "loss": round(float(loss), 4) if loss is not None else None,
                    "lr": float(lr),
                    "progress": progress,
                }
            )

    os.makedirs(args.output_dir, exist_ok=True)
    training_args = TrainingArguments(
        output_dir=args.output_dir,
        num_train_epochs=args.epochs,
        per_device_train_batch_size=1,
        gradient_accumulation_steps=4,
        learning_rate=args.lr,
        logging_steps=1,
        save_strategy="no",
        fp16=(device == "cuda"),
        report_to=[],
    )

    trainer = Trainer(
        model=model,
        args=training_args,
        train_dataset=tokenized,
        data_collator=DataCollatorForLanguageModeling(tokenizer=tokenizer, mlm=False),
        callbacks=[ProgressCallback()],
    )

    emit({"event": "status", "message": "Starting LoRA training loop..."})
    trainer.train()

    emit({"event": "status", "message": f"Saving LoRA adapter to {args.output_dir}..."})
    model.save_pretrained(args.output_dir)
    tokenizer.save_pretrained(args.output_dir)
    emit({"event": "complete", "output_dir": args.output_dir})
    return 0


if __name__ == "__main__":
    sys.exit(main())
