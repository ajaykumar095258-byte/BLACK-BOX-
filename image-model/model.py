"""BLACKBOX Relational Pixel Field (RPF) v2.

Project-authored field generator. A learned per-example memory code and a
class field initialize a spatial state; learned local relations refine it.
No pretrained weights or downloaded model architecture are used.
"""
import torch
from torch import nn
import torch.nn.functional as F


class RelationalPixelField(nn.Module):
    def __init__(self, class_count: int, sample_count: int,
                 field_size: int = 8, steps: int = 4, latent_size: int = 16):
        super().__init__()
        if min(class_count, sample_count, steps, latent_size) < 1 or field_size < 2:
            raise ValueError("invalid RPF dimensions")
        self.class_count = class_count
        self.sample_count = sample_count
        self.field_size = field_size
        self.steps = steps
        self.latent_size = latent_size
        self.class_field = nn.Parameter(torch.randn(class_count, 8, field_size, field_size) * 0.04)
        self.sample_memory = nn.Embedding(sample_count, latent_size)
        self.memory_to_field = nn.Linear(latent_size, 8 * field_size * field_size)
        self.relation = nn.Parameter(torch.randn(8, 8, 3, 3) * 0.02)
        self.bias = nn.Parameter(torch.zeros(8))
        self.color_map = nn.Conv2d(8, 3, kernel_size=1)

    def field(self, labels, sample_ids, memory_mix=None):
        latent = self.sample_memory(sample_ids)
        if memory_mix is not None:
            latent = latent + memory_mix
        learned = self.memory_to_field(latent).view(
            -1, 8, self.field_size, self.field_size)
        state = self.class_field[labels] + learned
        for _ in range(self.steps):
            neighbor = F.conv2d(state, self.relation, padding=1)
            state = torch.tanh(state + 0.12 * neighbor + self.bias[None, :, None, None])
        return state

    def forward(self, labels, sample_ids, image_size: int = 32, noise_scale: float = 0.0):
        state = self.field(labels, sample_ids)
        if noise_scale:
            state = state + torch.randn_like(state) * noise_scale
        rgb = torch.sigmoid(self.color_map(state))
        return F.interpolate(rgb, size=(image_size, image_size),
                             mode="bilinear", align_corners=False)
