# Montréal Mania

A living, walkable downtown Montréal in your browser. Real streets, real buildings, ray-traced light, and people with somewhere to be.

**Based on [Toronto by Houssam Haidar](https://github.com/hhaidar/toronto-simulator)**, changed by SJ Studios.

## The city

- **Place**: 3.7 by 2.9 km from the river to Mount Royal and Le Plateau, with Old Montréal, McGill, the lookout and the lit cross
- **Life**: rush hours, buses, cyclists, roadworks with orange cones, terraces and nights out
- **Light and weather**: every hour and every season
- **Cars**: walk up to one, press `E` and drive

## Start it

On Windows: double-click `Start Montreal.bat`. The first time it builds the city, which takes a minute or two.

Anywhere else, with [Bun](https://bun.sh):

```sh
bun install
bun run dev      # http://localhost:3000, for working on it
```

`bun run build` writes the finished site to `dist/`, and `bun run start` serves it. The city needs WebGPU: Chrome or Edge on a computer with a graphics card runs it best.

| Key | |
| --- | --- |
| `W` `A` `S` `D`, mouse | Walk and look |
| `Shift` `Space` | Run, jump |
| `E` | Into a car, and out again |
| `F` | Fly or land |
| `M` | Map |
| `T` | Camera tour |
| `Tab` | Menu: time, weather, graphics |

How the map and the cars were made: [tools/montreal](tools/montreal/README.md).

## Licence

[Toronto Simulator License 1.0](LICENSE): the terms of the AGPL 3, changed so that nobody may use the city for violence, violent games included.

- You may use, change and share it. Whoever passes it on, or puts a changed version online, shares the source under the same licence.
- Whatever is built on it shows its users "Based on Toronto by Houssam Haidar", with a link to the original.
- Data, pictures, sounds, figures and libraries of others keep [their own licences](CREDITS.md).
