# /etc/environment contains literal KEY=value pairs, never shell commands.
declare -A __ce_global=()
__ce_sync() {
    local line key value
    local -A next=()
    if [[ -f /etc/environment ]]; then
        while IFS= read -r line || [[ -n $line ]]; do
            [[ $line =~ ^([a-zA-Z_][a-zA-Z0-9_]*)=(.*)$ ]] || continue
            key=${BASH_REMATCH[1]}
            value=${BASH_REMATCH[2]}
            if [[ $value == \"*\" || $value == \'*\' ]]; then value=${value:1:-1}; fi
            next[$key]=$value
        done < /etc/environment
    fi
    for key in "${!__ce_global[@]}"; do
        if [[ ! -v next[$key] ]]; then
            unset -v "$key"
            unset '__ce_global[$key]'
        fi
    done
    for key in "${!next[@]}"; do
        if [[ ! -v __ce_global[$key] || ${next[$key]} != "${__ce_global[$key]}" ]]; then
            export "$key=${next[$key]}"
            __ce_global[$key]=${next[$key]}
        fi
    done
}
__ce_sync
if [[ $- != *i* ]]; then
    exec /bin/bash -c "$1"
fi
[[ -f ~/.bashrc ]] && . ~/.bashrc
__ce_publish() {
    __ce_sync
    local prefix=/run/ce-shells/$BASHPID
    /usr/bin/env -0 > "$prefix.part" && /usr/bin/mv -f "$prefix.part" "$prefix.env"
}
if [[ -z $(trap -p EXIT) ]]; then
    trap '/usr/bin/rm -f "/run/ce-shells/$BASHPID.env" "/run/ce-shells/$BASHPID.part"' EXIT
fi
PROMPT_COMMAND+=(__ce_publish)
