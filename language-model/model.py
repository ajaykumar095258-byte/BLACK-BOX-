"""BLACKBOX decoder-only transformer language model."""
import math
import torch
from torch import nn


class CharacterTokenizer:
    def __init__(self, characters=None):
        self.characters = sorted(set(characters or []))
        self.to_id = {char: index for index, char in enumerate(self.characters)}

    @classmethod
    def train(cls, text):
        if not isinstance(text, str) or not text:
            raise ValueError("training text must not be empty")
        return cls(text)

    def encode(self, text):
        unknown = sorted(set(text) - set(self.to_id))
        if unknown:
            raise ValueError("text contains characters outside the trained vocabulary")
        return [self.to_id[char] for char in text]

    def decode(self, ids):
        if any(not isinstance(index, int) or index < 0 or index >= len(self.characters) for index in ids):
            raise ValueError("token ID outside vocabulary")
        return "".join(self.characters[index] for index in ids)

    def state_dict(self):
        return {"characters": self.characters}

    @classmethod
    def from_state_dict(cls, state):
        if not isinstance(state, dict) or not isinstance(state.get("characters"), list):
            raise ValueError("invalid tokenizer state")
        return cls(state["characters"])


class CausalSelfAttention(nn.Module):
    def __init__(self, width, heads, dropout):
        super().__init__()
        if width % heads:
            raise ValueError("width must be divisible by heads")
        self.heads = heads
        self.head_width = width // heads
        self.qkv = nn.Linear(width, width * 3)
        self.projection = nn.Linear(width, width)
        self.dropout = nn.Dropout(dropout)

    def forward(self, x):
        batch, length, width = x.shape
        q, k, v = self.qkv(x).chunk(3, dim=-1)
        def split(tensor):
            return tensor.view(batch, length, self.heads, self.head_width).transpose(1, 2)
        q, k, v = split(q), split(k), split(v)
        mask = torch.triu(torch.ones(length, length, device=x.device, dtype=torch.bool), diagonal=1)
        scores = (q @ k.transpose(-2, -1)) / math.sqrt(self.head_width)
        scores = scores.masked_fill(mask, torch.finfo(scores.dtype).min)
        weights = self.dropout(torch.softmax(scores, dim=-1))
        attended = (weights @ v).transpose(1, 2).contiguous().view(batch, length, width)
        return self.dropout(self.projection(attended))


class TransformerBlock(nn.Module):
    def __init__(self, width, heads, dropout):
        super().__init__()
        self.norm1 = nn.LayerNorm(width)
        self.attention = CausalSelfAttention(width, heads, dropout)
        self.norm2 = nn.LayerNorm(width)
        self.feed_forward = nn.Sequential(
            nn.Linear(width, width * 4), nn.GELU(), nn.Linear(width * 4, width), nn.Dropout(dropout)
        )

    def forward(self, x):
        x = x + self.attention(self.norm1(x))
        return x + self.feed_forward(self.norm2(x))


class BLACKBOXLanguageTransformer(nn.Module):
    def __init__(self, vocab_size, context_length=128, width=128, layers=4, heads=4, dropout=0.1):
        super().__init__()
        if vocab_size < 2 or context_length < 2 or width < 8 or layers < 1 or heads < 1:
            raise ValueError("invalid transformer dimensions")
        if width % heads:
            raise ValueError("width must be divisible by heads")
        self.context_length = context_length
        self.token_embedding = nn.Embedding(vocab_size, width)
        self.position_embedding = nn.Embedding(context_length, width)
        self.blocks = nn.Sequential(*(TransformerBlock(width, heads, dropout) for _ in range(layers)))
        self.norm = nn.LayerNorm(width)
        self.output = nn.Linear(width, vocab_size, bias=False)
        self.output.weight = self.token_embedding.weight

    def forward(self, tokens):
        if tokens.ndim != 2 or tokens.shape[1] > self.context_length:
            raise ValueError("tokens must be [batch, sequence] within context length")
        positions = torch.arange(tokens.shape[1], device=tokens.device)
        x = self.token_embedding(tokens) + self.position_embedding(positions)[None, :, :]
        return self.output(self.norm(self.blocks(x)))

    @torch.no_grad()
    def generate(self, tokens, max_new_tokens=100, temperature=0.8, top_k=40):
        if tokens.ndim != 2 or tokens.shape[1] == 0:
            raise ValueError("generation prompt must contain at least one token")
        if max_new_tokens < 1 or temperature <= 0 or top_k < 1:
            raise ValueError("invalid generation settings")
        self.eval()
        for _ in range(max_new_tokens):
            context = tokens[:, -self.context_length:]
            logits = self(context)[:, -1, :] / temperature
            k = min(top_k, logits.shape[-1])
            values, _ = torch.topk(logits, k)
            logits[logits < values[:, [-1]]] = -float("inf")
            next_token = torch.multinomial(torch.softmax(logits, dim=-1), 1)
            tokens = torch.cat((tokens, next_token), dim=1)
        return tokens
