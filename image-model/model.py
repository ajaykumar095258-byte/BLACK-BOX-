"""BLACKBOX Relational Pixel Field (RPF).

Project-authored trainable spatial-field generator. It uses no downloaded,
pretrained, or third-party model weights. The field is seeded per class and
refined by learned local relations before being decoded to RGB pixels.
"""
import torch
from torch import nn
import torch.nn.functional as F


class RelationalPixelField(nn.Module):
    def __init__(self, class_count: int, field_size: int = 8, steps: int = 4):
        super().__init__()
        if class_count < 1 or field_size < 2 or steps < 1:
            raise ValueError("class_count, field_size and steps must be positive")
        self.class_count = class_count
        self.field_size = field_size
        self.steps = steps
        self.seed_field = nn.Parameter(torch.randn(class_count, 8, field_size, field_size) * 0.08)
        self.relation = nn.Parameter(torch.randn(8, 8, 3, 3) * 0.025)
        self.bias = nn.Parameter(torch.zeros(8))
        self.color_map = nn.Conv2d(8, 3, kernel_size=1)

    def field(self, labels):
        state = self.seed_field[labels]
        for _ in range(self.steps):
            neighbor = F.conv2d(state, self.relation, padding=1)
            state = torch.tanh(state + 0.15 * neighbor + self.bias[None, :, None, None])
        return state

    def forward(self, labels, image_size: int = 32, noise_scale: float = 0.0):
        state = self.field(labels)
        if noise_scale:
            state = state + torch.randn_like(state) * noise_scale
        rgb = torch.sigmoid(self.color_map(state))
        return F.interpolate(rgb, size=(image_size, image_size), mode="bilinear", align_corners=False)
