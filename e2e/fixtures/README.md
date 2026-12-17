# Test files

`night-drive.mp3` is made for these tests and contains no third-party material: 6 seconds of a 440 Hz tone with a click every half second (mono, 22.05 kHz, 32 kbps) and the tags Night Drive, Aya and Roads. It was made with:

    ffmpeg -f lavfi -i "sine=frequency=440:duration=6,volume='if(lt(mod(t,0.5),0.08),1,0.05)':eval=frame" -ac 1 -ar 22050 -b:a 32k -metadata title="Night Drive" -metadata artist="Aya" -metadata album="Roads" -id3v2_version 3 night-drive.mp3
