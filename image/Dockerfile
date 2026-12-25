# What the rented GPU runs: ACE-Step in its own Python, Syntone's runner, and gpunit's boot.py, which
# serves the tunnel and stops the GPU. The models are not in it: they are downloaded at each start.
# GitHub builds it (.github/workflows/image.yml); the digest that is rented is in the server's code.
FROM ghcr.io/void-linux/void-glibc-full@sha256:7e81d4d41eb8c5e98faf52cc600f4ccebb51681562898809d8ced34ec572fd5d
LABEL org.opencontainers.image.source=https://github.com/alxb1t/syntone

# Void has no releases: all of it is brought up to date, xbps itself first. python3 is for boot.py,
# the two libraries are for PyTorch. Void gives root bash, which its image lacks, and sshd lets no one
# in whose shell is missing: root gets sh. A key of the host is made at each start, never here.
RUN xbps-install -Syu xbps \
 && xbps-install -yu \
 && xbps-install -y python3 openssh ca-certificates libstdc++ libgcc \
 && usermod --shell /bin/sh root \
 && rm -rf /var/cache/xbps/* /etc/ssh/ssh_host_*

ADD --checksum=sha256:393349c15207ac257ae708eb516d2b92949354a10811c9688fcefd33cf71fd33 https://raw.githubusercontent.com/alxb1t/gpunit/v0.12.4/boot/boot.py /opt/gpunit/boot.py
ADD https://github.com/ace-step/ACE-Step-1.5.git#2e59c9d00d62c86ddb3d3b779203a20663f001f7 /opt/ace

# Every package of ACE-Step's lock file, as a wheel. Python 3.11, because only for it the lock file
# has flash-attn, which the language model's vllm backend needs to be fast. ACE-Step itself and the
# nano-vllm in it are not installed but found where they are: nothing is built from source.
RUN --mount=from=ghcr.io/astral-sh/uv:0.11.32@sha256:df4cae8f3a96d175e2e5f992e597550000edbe78fdc2594d5cd8de1a217f504c,source=/uv,target=/usr/local/bin/uv \
    cd /opt/ace \
 && export UV_PROJECT_ENVIRONMENT=/opt/venv UV_PYTHON_INSTALL_DIR=/opt/python UV_COMPILE_BYTECODE=1 \
 && uv sync --frozen --no-dev --no-build --no-cache --managed-python --python 3.11.15 \
      --no-install-project --no-install-package nano-vllm \
 && printf '%s\n' /opt/ace /opt/ace/acestep/third_parts/nano-vllm \
      > /opt/venv/lib/python3.11/site-packages/ace-step.pth

COPY runner.py ace_step.py /opt/syntone/

# `python3` stays Void's own, for boot.py; `hf`, which downloads the models, is ACE-Step's.
ENV PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/opt/venv/bin
ENV DO_NOT_TRACK=1 HF_HUB_DISABLE_TELEMETRY=1 GRADIO_ANALYTICS_ENABLED=False
WORKDIR /srv/syntone
ENTRYPOINT ["python3", "/opt/gpunit/boot.py", "--"]
CMD ["/opt/venv/bin/python", "/opt/syntone/ace_step.py", "/srv/syntone"]
