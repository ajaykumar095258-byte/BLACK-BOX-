"""BLACKBOX TinyGen: a small class-conditioned variational image model.

This is original project code. It learns from images supplied in class folders;
it does not download or use pretrained weights.
"""
from torch import nn
import torch


class TinyGen(nn.Module):
    def __init__(self, class_count: int, latent_dim: int = 64, image_size: int = 32):
        super().__init__()
        self.class_count = class_count
        self.latent_dim = latent_dim
        self.image_size = image_size
        pixels = 3 * image_size * image_size
        self.embedding = nn.Embedding(class_count, 16)
        self.encoder = nn.Sequential(nn.Linear(pixels + 16, 512), nn.ReLU(),
                                     nn.Linear(512, 256), nn.ReLU())
        self.mu = nn.Linear(256, latent_dim)
        self.logvar = nn.Linear(256, latent_dim)
        self.decoder = nn.Sequential(nn.Linear(latent_dim + 16, 256), nn.ReLU(),
                                     nn.Linear(256, 512), nn.ReLU(),
                                     nn.Linear(512, pixels), nn.Sigmoid())

    def encode(self, image, label):
        flat = image.flatten(start_dim=1)
        hidden = self.encoder(torch.cat((flat, self.embedding(label)), dim=1))
        return self.mu(hidden), self.logvar(hidden).clamp(-12, 8)

    def reparameterize(self, mu, logvar):
        return mu + torch.randn_like(mu) * torch.exp(0.5 * logvar)

    def decode(self, latent, label):
        return self.decoder(torch.cat((latent, self.embedding(label)), dim=1))

    def forward(self, image, label):
        mu, logvar = self.encode(image, label)
        latent = self.reparameterize(mu, logvar)
        return self.decode(latent, label), mu, logvar
